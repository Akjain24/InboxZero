import {
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  PAUSE_BETWEEN_BATCHES_MS,
  UNREAD_LABEL,
} from "@/lib/batchPlan";
import {
  parseFromHeader,
  UNKNOWN_SENDER,
  type SenderLeaderboardEntry,
} from "@/lib/topSendersPlan";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const METADATA_CONCURRENCY = 15;

interface ListMessagesResponse {
  messages?: Array<{ id: string }>;
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

interface MessageMetadataResponse {
  id?: string;
  sizeEstimate?: number;
  payload?: {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

export interface MarkReadRunResult {
  matchedCount: number;
  processedCount: number;
  elapsedMs: number;
}

export interface TopSendersScanResult {
  query: string;
  matchedEstimate: number;
  scannedCount: number;
  senders: SenderLeaderboardEntry[];
  elapsedMs: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function gmailFetch(
  token: string,
  path: string,
  init?: RequestInit
): Promise<Response> {
  const response = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Gmail API error (${response.status}): ${body.slice(0, 140) || response.statusText}`
    );
  }

  return response;
}

async function fetchMatchingIdsUpTo(
  token: string,
  query: string,
  maxIds?: number
): Promise<{ ids: string[]; resultSizeEstimate: number }> {
  if (!token) {
    throw new Error("Missing OAuth access token.");
  }
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error("Cleanup query must not be empty.");
  }

  const ids: string[] = [];
  let pageToken: string | undefined;
  let resultSizeEstimate = 0;

  do {
    const remaining =
      maxIds !== undefined ? Math.max(1, maxIds - ids.length) : MAX_PAGE_SIZE;
    const params = new URLSearchParams({
      q: cleanQuery,
      maxResults: String(Math.min(MAX_PAGE_SIZE, remaining)),
    });
    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const res = await gmailFetch(token, `/messages?${params.toString()}`);
    const data = (await res.json()) as ListMessagesResponse;
    if (typeof data.resultSizeEstimate === "number") {
      resultSizeEstimate = Math.max(resultSizeEstimate, data.resultSizeEstimate);
    }
    if (Array.isArray(data.messages)) {
      for (const msg of data.messages) {
        if (msg.id) {
          ids.push(msg.id);
          if (maxIds !== undefined && ids.length >= maxIds) {
            return { ids, resultSizeEstimate: Math.max(resultSizeEstimate, ids.length) };
          }
        }
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return { ids, resultSizeEstimate: Math.max(resultSizeEstimate, ids.length) };
}

/**
 * Fetches matching message IDs across pages (500 IDs/page) without reading message bodies,
 * mirroring BatchExecutionService.fetchAllMessageIds.
 */
export async function fetchAllMatchingIds(
  token: string,
  query: string
): Promise<string[]> {
  const { ids } = await fetchMatchingIdsUpTo(token, query);
  return ids;
}

/**
 * Modifies labels across all messages matching `query` in chunks of 1,000 IDs
 * with a 300ms pause between calls, mirroring BatchExecutionService.batchModifyLabels.
 */
export async function executeBatchModify(
  token: string,
  query: string,
  addLabelIds: string[],
  removeLabelIds: string[],
  onBatchProgress?: (processed: number, total: number, batch: number, totalBatches: number) => void
): Promise<MarkReadRunResult> {
  if (addLabelIds.length === 0 && removeLabelIds.length === 0) {
    throw new Error("At least one label change is required.");
  }

  const startedAt = Date.now();
  const ids = await fetchAllMatchingIds(token, query);

  if (ids.length === 0) {
    return { matchedCount: 0, processedCount: 0, elapsedMs: Date.now() - startedAt };
  }

  const totalBatches = Math.ceil(ids.length / MAX_BATCH_SIZE);
  let processed = 0;

  for (let i = 0; i < ids.length; i += MAX_BATCH_SIZE) {
    const batchNum = Math.floor(i / MAX_BATCH_SIZE) + 1;
    const chunk = ids.slice(i, i + MAX_BATCH_SIZE);

    const payload: {
      ids: string[];
      addLabelIds?: string[];
      removeLabelIds?: string[];
    } = { ids: chunk };
    if (addLabelIds.length > 0) payload.addLabelIds = addLabelIds;
    if (removeLabelIds.length > 0) payload.removeLabelIds = removeLabelIds;

    await gmailFetch(token, "/messages/batchModify", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    processed += chunk.length;
    onBatchProgress?.(processed, ids.length, batchNum, totalBatches);

    if (i + MAX_BATCH_SIZE < ids.length) {
      await sleep(PAUSE_BETWEEN_BATCHES_MS);
    }
  }

  return {
    matchedCount: ids.length,
    processedCount: processed,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Removes the UNREAD label in chunks of 1,000 IDs with a 300ms pause between calls.
 */
export async function executeBatchMarkRead(
  token: string,
  query: string,
  onBatchProgress?: (processed: number, total: number, batch: number, totalBatches: number) => void
): Promise<MarkReadRunResult> {
  return executeBatchModify(token, query, [], [UNREAD_LABEL], onBatchProgress);
}

/**
 * Scans up to `scanLimit` matching messages using header-only metadata (`From` + `sizeEstimate`),
 * returning the top `topN` senders ranked descending by message count.
 */
export async function scanTopSenders(
  token: string,
  query: string,
  scanLimit = 200,
  topN = 10
): Promise<TopSendersScanResult> {
  const safeLimit = Number.isFinite(scanLimit) ? Math.max(1, Math.min(500, Math.floor(scanLimit))) : 200;
  const safeTopN = Number.isFinite(topN) ? Math.max(1, Math.min(50, Math.floor(topN))) : 10;

  const startedAt = Date.now();
  const { ids, resultSizeEstimate } = await fetchMatchingIdsUpTo(token, query, safeLimit);
  if (ids.length === 0) {
    return {
      query: query.trim(),
      matchedEstimate: 0,
      scannedCount: 0,
      senders: [],
      elapsedMs: Date.now() - startedAt,
    };
  }

  const accByEmail = new Map<
    string,
    { email: string; displayName: string; count: number; totalBytes: number }
  >();

  for (let i = 0; i < ids.length; i += METADATA_CONCURRENCY) {
    const slice = ids.slice(i, i + METADATA_CONCURRENCY);
    const messages = await Promise.all(
      slice.map(async (id) => {
        const res = await gmailFetch(
          token,
          `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From`
        );
        return (await res.json()) as MessageMetadataResponse;
      })
    );

    for (const msg of messages) {
      const fromHeader = msg.payload?.headers?.find(
        (h) => h.name?.toLowerCase() === "from"
      )?.value;
      const parsed = parseFromHeader(fromHeader);
      const existing = accByEmail.get(parsed.email);
      const sizeBytes = typeof msg.sizeEstimate === "number" && msg.sizeEstimate > 0 ? msg.sizeEstimate : 0;
      if (existing) {
        existing.count += 1;
        existing.totalBytes += sizeBytes;
        if (!existing.displayName && parsed.displayName) {
          existing.displayName = parsed.displayName;
        }
      } else {
        accByEmail.set(parsed.email, {
          email: parsed.email,
          displayName: parsed.displayName,
          count: 1,
          totalBytes: sizeBytes,
        });
      }
    }
  }

  const sorted = Array.from(accByEmail.values())
    .sort((a, b) => b.count - a.count || a.email.localeCompare(b.email))
    .slice(0, safeTopN);

  const senders: SenderLeaderboardEntry[] = sorted.map((item) => ({
    id: item.email,
    email: item.email,
    displayName: item.displayName || item.email,
    category: "Updates",
    totalCount: item.count,
    unreadCount: item.count,
    inboxCount: item.count,
    totalSizeMb: Number((item.totalBytes / (1024 * 1024)).toFixed(1)),
    protectedVip: item.email === UNKNOWN_SENDER,
    sampleSubject: "",
  }));

  return {
    query: query.trim(),
    matchedEstimate: resultSizeEstimate,
    scannedCount: ids.length,
    senders,
    elapsedMs: Date.now() - startedAt,
  };
}

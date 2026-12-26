import {
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  PAUSE_BETWEEN_BATCHES_MS,
  UNREAD_LABEL,
} from "@/lib/batchPlan";
import {
  clampSampleLimit,
  DEFAULT_SAMPLE_LIMIT,
  type DryRunResult,
  type EmailPreview,
} from "@/lib/dryRunPlan";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const PREVIEW_HEADERS = ["From", "Subject", "Date"] as const;

interface ListMessagesResponse {
  messages?: Array<{ id: string }>;
  nextPageToken?: string;
}

interface MessageHeader {
  name?: string;
  value?: string;
}

interface MetadataMessageResponse {
  id?: string;
  snippet?: string;
  payload?: {
    headers?: MessageHeader[];
  };
}

export interface MarkReadRunResult {
  matchedCount: number;
  processedCount: number;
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

/**
 * Fetches matching message IDs across pages (500 IDs/page) without reading message bodies,
 * mirroring BatchExecutionService.fetchAllMessageIds.
 */
export async function fetchAllMatchingIds(
  token: string,
  query: string
): Promise<string[]> {
  if (!token) {
    throw new Error("Missing OAuth access token.");
  }
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error("Cleanup query must not be empty.");
  }

  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q: cleanQuery,
      maxResults: String(MAX_PAGE_SIZE),
    });
    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const res = await gmailFetch(token, `/messages?${params.toString()}`);
    const data = (await res.json()) as ListMessagesResponse;
    if (Array.isArray(data.messages)) {
      for (const msg of data.messages) {
        if (msg.id) ids.push(msg.id);
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return ids;
}

/**
 * Removes the UNREAD label in chunks of 1,000 IDs with a 300ms pause between calls,
 * mirroring BatchExecutionService.batchModifyLabels.
 */
export async function executeBatchMarkRead(
  token: string,
  query: string,
  onBatchProgress?: (processed: number, total: number, batch: number, totalBatches: number) => void
): Promise<MarkReadRunResult> {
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

    await gmailFetch(token, "/messages/batchModify", {
      method: "POST",
      body: JSON.stringify({
        ids: chunk,
        removeLabelIds: [UNREAD_LABEL],
      }),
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

function findHeader(headers: MessageHeader[] | undefined, name: string, fallback: string): string {
  if (!headers) return fallback;
  const target = name.toLowerCase();
  for (const header of headers) {
    if (header.name?.toLowerCase() === target && header.value && header.value.trim().length > 0) {
      return header.value;
    }
  }
  return fallback;
}

/**
 * Read-only dry-run preview mirroring DryRunService.preview:
 * counts matching IDs and fetches metadata headers (From, Subject, Date) for up to sampleLimit messages.
 */
export async function fetchDryRunPreview(
  token: string,
  query: string,
  sampleLimit = DEFAULT_SAMPLE_LIMIT
): Promise<DryRunResult> {
  const startedAt = Date.now();
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error("Cleanup query must not be empty.");
  }

  const limit = clampSampleLimit(sampleLimit);
  const ids = await fetchAllMatchingIds(token, cleanQuery);

  if (ids.length === 0 || limit === 0) {
    return {
      query: cleanQuery,
      matchedCount: ids.length,
      samples: [],
      elapsedMs: Date.now() - startedAt,
    };
  }

  const targetIds = ids.slice(0, limit);
  const headerParams = PREVIEW_HEADERS.map(
    (header) => `metadataHeaders=${encodeURIComponent(header)}`
  ).join("&");

  const samples: EmailPreview[] = await Promise.all(
    targetIds.map(async (fallbackId) => {
      const res = await gmailFetch(
        token,
        `/messages/${encodeURIComponent(fallbackId)}?format=metadata&${headerParams}`
      );
      const data = (await res.json()) as MetadataMessageResponse;
      const headers = data.payload?.headers;
      return {
        id: data.id || fallbackId,
        from: findHeader(headers, "From", "(unknown)"),
        subject: findHeader(headers, "Subject", "(no subject)"),
        date: findHeader(headers, "Date", ""),
        snippet: data.snippet ?? "",
      };
    })
  );

  return {
    query: cleanQuery,
    matchedCount: ids.length,
    samples,
    elapsedMs: Date.now() - startedAt,
  };
}

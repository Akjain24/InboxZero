import {
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  PAUSE_BETWEEN_BATCHES_MS,
  UNREAD_LABEL,
} from "@/lib/batchPlan";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const DEFAULT_SIZE_SAMPLE_LIMIT = 25;

interface ListMessagesResponse {
  messages?: Array<{ id: string }>;
  nextPageToken?: string;
}

interface MinimalMessageResponse {
  id?: string;
  sizeEstimate?: number;
}

export interface BatchRunResult {
  matchedCount: number;
  processedCount: number;
  elapsedMs: number;
}

export type MarkReadRunResult = BatchRunResult;

export interface DryRunEstimate {
  matchedCount: number;
  estimatedMb: number;
  extrapolated: boolean;
}

export interface BatchModifyOptions {
  addLabelIds?: string[];
  removeLabelIds?: string[];
}

export type BatchProgressCallback = (
  processed: number,
  total: number,
  batch: number,
  totalBatches: number
) => void;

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
 * Counts matching messages and estimates storage using minimal metadata (`sizeEstimate`) only.
 */
export async function fetchDryRunEstimate(
  token: string,
  query: string,
  sampleLimit = DEFAULT_SIZE_SAMPLE_LIMIT
): Promise<DryRunEstimate> {
  const ids = await fetchAllMatchingIds(token, query);
  if (ids.length === 0) {
    return { matchedCount: 0, estimatedMb: 0, extrapolated: false };
  }

  const sampleCount = Math.min(Math.max(0, sampleLimit), ids.length);
  if (sampleCount === 0) {
    return { matchedCount: ids.length, estimatedMb: 0, extrapolated: false };
  }

  const sampled = await Promise.all(
    ids.slice(0, sampleCount).map(async (id) => {
      const res = await gmailFetch(token, `/messages/${encodeURIComponent(id)}?format=minimal`);
      const data = (await res.json()) as MinimalMessageResponse;
      return typeof data.sizeEstimate === "number" && data.sizeEstimate > 0
        ? data.sizeEstimate
        : 0;
    })
  );

  const sampledBytes = sampled.reduce((sum, bytes) => sum + bytes, 0);
  const extrapolated = ids.length > sampleCount;
  const totalBytes = extrapolated
    ? (sampledBytes / sampleCount) * ids.length
    : sampledBytes;

  return {
    matchedCount: ids.length,
    estimatedMb: Number((totalBytes / (1024 * 1024)).toFixed(1)),
    extrapolated,
  };
}

async function runChunkedBatch(
  token: string,
  query: string,
  path: string,
  buildBody: (ids: string[]) => Record<string, unknown>,
  onBatchProgress?: BatchProgressCallback
): Promise<BatchRunResult> {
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

    await gmailFetch(token, path, {
      method: "POST",
      body: JSON.stringify(buildBody(chunk)),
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
 * Updates Gmail labels in chunks of 1,000 IDs with a 300ms pause between calls,
 * mirroring BatchExecutionService.batchModifyLabels.
 */
export async function executeBatchModify(
  token: string,
  query: string,
  options: BatchModifyOptions,
  onBatchProgress?: BatchProgressCallback
): Promise<BatchRunResult> {
  const addLabelIds = options.addLabelIds ?? [];
  const removeLabelIds = options.removeLabelIds ?? [];
  if (addLabelIds.length === 0 && removeLabelIds.length === 0) {
    throw new Error("At least one label addition or removal is required.");
  }

  return runChunkedBatch(
    token,
    query,
    "/messages/batchModify",
    (ids) => ({
      ids,
      ...(addLabelIds.length > 0 ? { addLabelIds } : {}),
      ...(removeLabelIds.length > 0 ? { removeLabelIds } : {}),
    }),
    onBatchProgress
  );
}

/**
 * Permanently deletes messages in chunks of 1,000 IDs,
 * mirroring BatchExecutionService.batchDeleteMessages.
 */
export async function executeBatchDelete(
  token: string,
  query: string,
  onBatchProgress?: BatchProgressCallback
): Promise<BatchRunResult> {
  return runChunkedBatch(
    token,
    query,
    "/messages/batchDelete",
    (ids) => ({ ids }),
    onBatchProgress
  );
}

/**
 * Removes the UNREAD label in chunks of 1,000 IDs with a 300ms pause between calls.
 */
export async function executeBatchMarkRead(
  token: string,
  query: string,
  onBatchProgress?: BatchProgressCallback
): Promise<MarkReadRunResult> {
  return executeBatchModify(
    token,
    query,
    { removeLabelIds: [UNREAD_LABEL] },
    onBatchProgress
  );
}

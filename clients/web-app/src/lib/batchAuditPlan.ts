import type { BatchActionKind, BatchAuditRun } from "@/data/sampleBatchRuns";
import {
  formatCount,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  PAUSE_BETWEEN_BATCHES_MS,
} from "@/lib/batchPlan";

/** Mirrors BatchExecutionService.MAX_RATE_LIMIT_RETRIES in Java backend. */
export const MAX_RATE_LIMIT_RETRIES = 3;

export type AuditOutcomeFilter =
  | "all"
  | "reversible"
  | "permanent"
  | "rate-limited";

export interface ExecutionTelemetry {
  messageCount: number;
  listPages: number;
  batchCalls: number;
  interBatchPauseMs: number;
  retriesApplied: number;
  exceedsRetryCap: boolean;
  backoffScheduleMs: number[];
  backoffTotalMs: number;
  estimatedTotalMs: number;
}

export interface AuditRunSummary {
  totalRuns: number;
  totalMatched: number;
  totalProcessed: number;
  reversibleCount: number;
  permanentCount: number;
  totalApiCalls: number;
  totalRetries429: number;
  totalElapsedMs: number;
}

export const ACTION_LABELS: Record<BatchActionKind, string> = {
  MARK_READ: "Mark Read",
  ARCHIVE: "Archive",
  TRASH: "Move to Trash",
  PERMANENT_DELETE: "Permanent Delete",
};

export {
  formatCount,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  PAUSE_BETWEEN_BATCHES_MS,
};

/**
 * Computes Gmail API pagination, batch chunk counts, inter-batch pauses,
 * and exponential backoff delays matching BatchExecutionService.
 */
export function calculateExecutionTelemetry(
  messageCount: number,
  pauseMs = PAUSE_BETWEEN_BATCHES_MS,
  simulated429Hits = 0
): ExecutionTelemetry {
  const safeCount = Number.isFinite(messageCount)
    ? Math.max(0, Math.floor(messageCount))
    : 0;
  const safePauseMs = Number.isFinite(pauseMs)
    ? Math.max(0, Math.floor(pauseMs))
    : PAUSE_BETWEEN_BATCHES_MS;
  const safeHits = Number.isFinite(simulated429Hits)
    ? Math.max(0, Math.floor(simulated429Hits))
    : 0;

  if (safeCount === 0) {
    return {
      messageCount: 0,
      listPages: 0,
      batchCalls: 0,
      interBatchPauseMs: 0,
      retriesApplied: 0,
      exceedsRetryCap: false,
      backoffScheduleMs: [],
      backoffTotalMs: 0,
      estimatedTotalMs: 0,
    };
  }

  const listPages = Math.ceil(safeCount / MAX_PAGE_SIZE);
  const batchCalls = Math.ceil(safeCount / MAX_BATCH_SIZE);
  const interBatchPauseMs = Math.max(0, batchCalls - 1) * safePauseMs;

  const exceedsRetryCap = safeHits > MAX_RATE_LIMIT_RETRIES;
  const retriesApplied = Math.min(safeHits, MAX_RATE_LIMIT_RETRIES);
  const backoffScheduleMs: number[] = [];
  let backoff = safePauseMs;
  for (let i = 0; i < retriesApplied; i += 1) {
    backoffScheduleMs.push(backoff);
    backoff *= 2;
  }

  const backoffTotalMs = backoffScheduleMs.reduce((sum, ms) => sum + ms, 0);
  const requestMs = listPages * 150 + batchCalls * 250;

  return {
    messageCount: safeCount,
    listPages,
    batchCalls,
    interBatchPauseMs,
    retriesApplied,
    exceedsRetryCap,
    backoffScheduleMs,
    backoffTotalMs,
    estimatedTotalMs: requestMs + interBatchPauseMs + backoffTotalMs,
  };
}

export function filterBatchRuns(
  runs: BatchAuditRun[],
  filter: AuditOutcomeFilter,
  search: string
): BatchAuditRun[] {
  const query = search.trim().toLowerCase();

  return runs.filter((run) => {
    if (filter === "reversible" && !run.reversible) return false;
    if (filter === "permanent" && run.reversible) return false;
    if (filter === "rate-limited" && run.retries429 === 0) return false;

    if (query.length > 0) {
      const hay = `${run.feature} ${run.query} ${ACTION_LABELS[run.actionKind]}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }

    return true;
  });
}

export function summarizeAuditRuns(runs: BatchAuditRun[]): AuditRunSummary {
  let totalMatched = 0;
  let totalProcessed = 0;
  let reversibleCount = 0;
  let permanentCount = 0;
  let totalApiCalls = 0;
  let totalRetries429 = 0;
  let totalElapsedMs = 0;

  for (const run of runs) {
    totalMatched += run.matchedCount;
    totalProcessed += run.processedCount;
    if (run.reversible) {
      reversibleCount += 1;
    } else {
      permanentCount += 1;
    }
    const telemetry = calculateExecutionTelemetry(
      run.processedCount,
      run.pauseMs,
      run.retries429
    );
    totalApiCalls += telemetry.listPages + telemetry.batchCalls;
    totalRetries429 += run.retries429;
    totalElapsedMs += run.elapsedMs;
  }

  return {
    totalRuns: runs.length,
    totalMatched,
    totalProcessed,
    reversibleCount,
    permanentCount,
    totalApiCalls,
    totalRetries429,
    totalElapsedMs,
  };
}

export function formatDurationMs(elapsedMs: number): string {
  const safe = Number.isFinite(elapsedMs) ? Math.max(0, Math.round(elapsedMs)) : 0;
  if (safe < 1000) {
    return `${safe} ms`;
  }
  return `${(safe / 1000).toFixed(1)}s`;
}

export function buildAuditExportJson(runs: BatchAuditRun[]): string {
  const summary = summarizeAuditRuns(runs);
  return JSON.stringify(
    {
      schema: "inboxzero.batch-audit.v1",
      scope: GMAIL_MODIFY_SCOPE,
      constants: {
        maxPageSize: MAX_PAGE_SIZE,
        maxBatchSize: MAX_BATCH_SIZE,
        maxRateLimitRetries: MAX_RATE_LIMIT_RETRIES,
      },
      summary,
      runs: runs.map((run) => ({
        id: run.id,
        executedAtIso: run.executedAtIso,
        feature: run.feature,
        query: run.query,
        actionKind: run.actionKind,
        reversible: run.reversible,
        cleanResult: {
          matchedCount: run.matchedCount,
          processedCount: run.processedCount,
          elapsedMs: run.elapsedMs,
        },
        pauseMs: run.pauseMs,
        retries429: run.retries429,
      })),
    },
    null,
    2
  );
}

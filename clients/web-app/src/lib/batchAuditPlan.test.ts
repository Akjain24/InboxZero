import { describe, expect, it } from "vitest";
import { INITIAL_BATCH_RUNS } from "@/data/sampleBatchRuns";
import {
  buildAuditExportJson,
  calculateExecutionTelemetry,
  filterBatchRuns,
  formatDurationMs,
  MAX_RATE_LIMIT_RETRIES,
  summarizeAuditRuns,
} from "@/lib/batchAuditPlan";

describe("batchAuditPlan", () => {
  it("returns zeroed telemetry when message count is zero or negative", () => {
    const zero = calculateExecutionTelemetry(0, 300, 2);
    expect(zero).toEqual({
      messageCount: 0,
      listPages: 0,
      batchCalls: 0,
      interBatchPauseMs: 0,
      retriesApplied: 0,
      exceedsRetryCap: false,
      backoffScheduleMs: [],
      backoffTotalMs: 0,
      estimatedTotalMs: 0,
    });

    expect(calculateExecutionTelemetry(-50).batchCalls).toBe(0);
  });

  it("calculates list pages (500/page), batch calls (1,000/call), and exponential backoff", () => {
    const telemetry = calculateExecutionTelemetry(2501, 300, 3);
    expect(telemetry.listPages).toBe(6);
    expect(telemetry.batchCalls).toBe(3);
    expect(telemetry.interBatchPauseMs).toBe(600);
    expect(telemetry.backoffScheduleMs).toEqual([300, 600, 1200]);
    expect(telemetry.backoffTotalMs).toBe(2100);
    expect(telemetry.exceedsRetryCap).toBe(false);
    expect(telemetry.estimatedTotalMs).toBe(6 * 150 + 3 * 250 + 600 + 2100);
  });

  it("flags simulated 429 hits beyond MAX_RATE_LIMIT_RETRIES", () => {
    const capped = calculateExecutionTelemetry(1000, 300, MAX_RATE_LIMIT_RETRIES + 1);
    expect(capped.retriesApplied).toBe(MAX_RATE_LIMIT_RETRIES);
    expect(capped.exceedsRetryCap).toBe(true);
  });

  it("filters audit runs by outcome and search text", () => {
    const permanent = filterBatchRuns(INITIAL_BATCH_RUNS, "permanent", "");
    expect(permanent).toHaveLength(1);
    expect(permanent[0].feature).toBe("TrashSpamService");

    const rateLimited = filterBatchRuns(INITIAL_BATCH_RUNS, "rate-limited", "");
    expect(rateLimited.every((r) => r.retries429 > 0)).toBe(true);
    expect(rateLimited).toHaveLength(2);

    const searchPromos = filterBatchRuns(INITIAL_BATCH_RUNS, "reversible", "promotions");
    expect(searchPromos).toHaveLength(1);
    expect(searchPromos[0].id).toBe("run-category-02");
  });

  it("summarizes totals and serializes valid CleanResult audit JSON", () => {
    const summary = summarizeAuditRuns(INITIAL_BATCH_RUNS);
    expect(summary.totalRuns).toBe(INITIAL_BATCH_RUNS.length);
    expect(summary.totalProcessed).toBe(26720);
    expect(summary.reversibleCount).toBe(5);
    expect(summary.permanentCount).toBe(1);
    expect(summary.totalRetries429).toBe(3);

    const parsed = JSON.parse(buildAuditExportJson(INITIAL_BATCH_RUNS));
    expect(parsed.schema).toBe("inboxzero.batch-audit.v1");
    expect(parsed.runs[0].cleanResult).toEqual({
      matchedCount: 12480,
      processedCount: 12480,
      elapsedMs: 10840,
    });
  });

  it("formats durations cleanly under and over one second", () => {
    expect(formatDurationMs(740)).toBe("740 ms");
    expect(formatDurationMs(3140)).toBe("3.1s");
  });
});

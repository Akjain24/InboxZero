import { describe, expect, it } from "vitest";
import { SAMPLE_DRY_RUN_RECORDS } from "@/data/sampleDryRun";
import {
  clampSampleLimit,
  evaluateSampleDryRun,
  matchesPreviewQuery,
  summarizeDryRunPlan,
} from "@/lib/dryRunPlan";

describe("dryRunPlan", () => {
  it("evaluates unread and category queries and caps sample previews", () => {
    const unread = evaluateSampleDryRun("is:unread", SAMPLE_DRY_RUN_RECORDS, 3);
    expect(unread.query).toBe("is:unread");
    expect(unread.samples).toHaveLength(3);
    expect(unread.matchedCount).toBeGreaterThan(0);

    const promos = evaluateSampleDryRun(
      "is:unread category:promotions",
      SAMPLE_DRY_RUN_RECORDS
    );
    expect(promos.samples.every((s) => s.id === "dry-2" || s.id === "dry-6" || s.id === "dry-8")).toBe(
      true
    );
  });

  it("supports older_than, larger, -is:starred, and OR operators", () => {
    const oldNonStarred = evaluateSampleDryRun(
      "older_than:90d -is:starred",
      SAMPLE_DRY_RUN_RECORDS
    );
    expect(oldNonStarred.samples.some((s) => s.id === "dry-5")).toBe(false);
    expect(oldNonStarred.samples.some((s) => s.id === "dry-2")).toBe(true);

    const heavy = evaluateSampleDryRun("larger:5M", SAMPLE_DRY_RUN_RECORDS);
    expect(heavy.samples.map((s) => s.id)).toEqual(["dry-4", "dry-7"]);

    const trashOrSpam = evaluateSampleDryRun(
      "in:trash OR in:spam",
      SAMPLE_DRY_RUN_RECORDS
    );
    expect(trashOrSpam.samples.map((s) => s.id)).toEqual(["dry-8", "dry-9"]);
  });

  it("rejects blank queries and clamps sampleLimit cleanly", () => {
    expect(() => evaluateSampleDryRun("   ", SAMPLE_DRY_RUN_RECORDS)).toThrow(
      "Enter a Gmail search query"
    );
    expect(clampSampleLimit(-4)).toBe(0);
    expect(clampSampleLimit(25)).toBe(10);
    expect(matchesPreviewQuery(SAMPLE_DRY_RUN_RECORDS[0], "")).toBe(false);
  });

  it("summarizes batch counts for dry-run match totals", () => {
    const summary = summarizeDryRunPlan(2500);
    expect(summary.formattedCount).toBe("2,500");
    expect(summary.totalBatches).toBe(3);
    expect(summary.listPages).toBe(5);
  });
});

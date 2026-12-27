import { describe, expect, it } from "vitest";
import { SAMPLE_DRY_RUN_RECORDS } from "@/data/sampleDryRun";
import {
  clampSampleLimit,
  DEFAULT_DRY_RUN_QUERY,
  evaluateDryRun,
  matchesDryRunQuery,
  parseQueryOperators,
  summarizeDryRunPlan,
} from "@/lib/dryRunPlan";

describe("dryRunPlan", () => {
  it("evaluates default is:unread query with bounded sample headers", () => {
    const result = evaluateDryRun(DEFAULT_DRY_RUN_QUERY, SAMPLE_DRY_RUN_RECORDS, 5);
    expect(result.query).toBe("is:unread");
    expect(result.matchedCount).toBeGreaterThan(0);
    expect(result.samples).toHaveLength(5);
    expect(result.samples.every((s) => s.unread)).toBe(true);
  });

  it("supports count-only mode when sampleLimit is 0", () => {
    const result = evaluateDryRun("is:unread", SAMPLE_DRY_RUN_RECORDS, 0);
    expect(result.matchedCount).toBeGreaterThan(0);
    expect(result.samples).toHaveLength(0);
  });

  it("filters by age, exclusions, attachment size, and OR branches", () => {
    const aged = evaluateDryRun("older_than:90d -is:starred", SAMPLE_DRY_RUN_RECORDS, 10);
    expect(aged.samples.every((s) => s.ageDays > 90 && !s.starred)).toBe(true);

    const heavy = evaluateDryRun("larger:10M", SAMPLE_DRY_RUN_RECORDS, 10);
    expect(heavy.samples.every((s) => s.sizeMb >= 10)).toBe(true);

    const trashOrSpam = evaluateDryRun("in:trash OR in:spam", SAMPLE_DRY_RUN_RECORDS, 10);
    expect(trashOrSpam.samples).toHaveLength(2);
    expect(
      trashOrSpam.samples.every((s) => s.folder === "trash" || s.folder === "spam")
    ).toBe(true);
  });

  it("matches sender exclusions and free-text terms", () => {
    const noGithub = evaluateDryRun("is:unread -from:github.com", SAMPLE_DRY_RUN_RECORDS, 20);
    expect(noGithub.samples.some((s) => s.from.includes("github.com"))).toBe(false);

    const invoice = SAMPLE_DRY_RUN_RECORDS.filter((record) =>
      matchesDryRunQuery(record, "invoice")
    );
    expect(invoice).toHaveLength(1);
    expect(invoice[0].id).toBe("msg-19a110");
  });

  it("rejects blank queries and clamps sample limit bounds", () => {
    expect(() => evaluateDryRun("   ", SAMPLE_DRY_RUN_RECORDS)).toThrow(
      /Enter a Gmail search query/
    );
    expect(clampSampleLimit(-4)).toBe(0);
    expect(clampSampleLimit(99)).toBe(20);
  });

  it("classifies query tokens and summarizes batch plan counts", () => {
    const tokens = parseQueryOperators("is:unread category:promotions -is:starred OR in:trash");
    expect(tokens).toEqual([
      { raw: "is:unread", kind: "filter" },
      { raw: "category:promotions", kind: "scope" },
      { raw: "-is:starred", kind: "exclusion" },
      { raw: "OR", kind: "connector" },
      { raw: "in:trash", kind: "scope" },
    ]);

    const summary = summarizeDryRunPlan(2500);
    expect(summary.totalBatches).toBe(3);
    expect(summary.listPages).toBe(5);
    expect(summary.formattedCount).toBe("2,500");
  });
});

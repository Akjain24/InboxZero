import { describe, expect, it } from "vitest";
import { buildGmailQuery, calculateBatchPlan, formatCount, getBatchSize } from "./batchPlan";

describe("calculateBatchPlan", () => {
  it("returns zero counts when inbox is already clean", () => {
    expect(calculateBatchPlan(0)).toEqual({
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    });
  });

  it("clamps negative inputs to zero", () => {
    expect(calculateBatchPlan(-42).totalBatches).toBe(0);
  });

  it("computes exact 500-page list and 1000-ID batch counts", () => {
    const plan = calculateBatchPlan(14280);
    expect(plan.totalMessages).toBe(14280);
    expect(plan.listPages).toBe(29);
    expect(plan.totalBatches).toBe(15);
    expect(plan.estimatedSeconds).toBeGreaterThan(0);
  });
});

describe("getBatchSize", () => {
  it("returns full 1,000 chunk and exact remainder on final batch", () => {
    expect(getBatchSize(1, 2450)).toBe(1000);
    expect(getBatchSize(3, 2450)).toBe(450);
    expect(getBatchSize(4, 2450)).toBe(0);
  });
});

describe("buildGmailQuery", () => {
  it("combines category, age, VIP guard, and search terms", () => {
    expect(
      buildGmailQuery({
        category: "Promotions",
        age: "90d",
        search: "amazon",
        excludeProtected: true,
      })
    ).toBe("is:unread category:promotions older_than:90d -is:starred amazon");
  });
});

describe("formatCount", () => {
  it("formats counts with locale grouping", () => {
    expect(formatCount(29986)).toBe("29,986");
  });
});

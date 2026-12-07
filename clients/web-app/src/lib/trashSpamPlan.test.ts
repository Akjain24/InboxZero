import { describe, expect, it } from "vitest";
import {
  buildTrashSpamQuery,
  calculateBatchPlan,
  calculateStorageImpact,
  daysUntilAutoPurge,
  filterTrashSpamItems,
  formatStorageMb,
  type TrashSpamCluster,
} from "@/lib/trashSpamPlan";

const FIXTURE: TrashSpamCluster[] = [
  {
    id: "ci-logs",
    bucket: "trash",
    senderName: "GitHub Actions",
    senderEmail: "noreply@github.com",
    sampleSubject: "[InboxZero] Run failed: main",
    sampleDate: "2026-11-12",
    snippet: "Build artifacts and workflow logs attached.",
    messageCount: 1450,
    totalSizeMb: 512,
    oldestDaysInFolder: 25,
    hasAttachment: true,
    likelyImportant: false,
    kept: false,
  },
  {
    id: "stripe-invoice",
    bucket: "trash",
    senderName: "Stripe Billing",
    senderEmail: "receipts@stripe.com",
    sampleSubject: "Receipt #4091-2204",
    sampleDate: "2026-11-28",
    snippet: "Payment receipt for cloud hosting.",
    messageCount: 12,
    totalSizeMb: 6.4,
    oldestDaysInFolder: 9,
    hasAttachment: true,
    likelyImportant: true,
    kept: true,
  },
  {
    id: "casino-spam",
    bucket: "spam",
    senderName: "Promo Blast",
    senderEmail: "deals@promo-example.test",
    sampleSubject: "Limited time offer",
    sampleDate: "2026-11-04",
    snippet: "Unsubscribe from promotional alerts.",
    messageCount: 820,
    totalSizeMb: 256,
    oldestDaysInFolder: 30,
    hasAttachment: false,
    likelyImportant: false,
    kept: false,
  },
];

describe("trashSpamPlan", () => {
  it("calculates batchDelete calls at 1,000 IDs per batch", () => {
    expect(calculateBatchPlan(0)).toEqual({
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    });

    const plan = calculateBatchPlan(2270);
    expect(plan.totalBatches).toBe(3);
    expect(plan.listPages).toBe(5);
    expect(plan.estimatedSeconds).toBeGreaterThan(1);
  });

  it("builds accurate Gmail queries for Trash and Spam buckets", () => {
    expect(
      buildTrashSpamQuery({ bucket: "all", age: "all", search: "" })
    ).toBe("(in:trash OR in:spam)");

    expect(
      buildTrashSpamQuery({ bucket: "trash", age: "7d", search: "receipt" })
    ).toBe("in:trash older_than:7d receipt");

    expect(
      buildTrashSpamQuery({ bucket: "spam", age: "30d", search: "promo blast" })
    ).toBe('in:spam older_than:30d "promo blast"');
  });

  it("filters by bucket, age, and search query", () => {
    expect(filterTrashSpamItems(FIXTURE, "spam", "all", "")).toHaveLength(1);
    expect(filterTrashSpamItems(FIXTURE, "all", "30d", "")).toHaveLength(1);
    expect(filterTrashSpamItems(FIXTURE, "trash", "7d", "stripe")).toHaveLength(1);
  });

  it("excludes kept items from selected storage freed and batch calculations", () => {
    const selectedIds = new Set(["ci-logs", "stripe-invoice", "casino-spam"]);
    const impact = calculateStorageImpact({
      items: FIXTURE,
      selectedIds,
      currentUsedGb: 13.8,
      quotaGb: 15.0,
    });

    // stripe-invoice (12 msgs, 6.4 MB) is kept=true, so only ci-logs + casino-spam are queued.
    expect(impact.keptCount).toBe(12);
    expect(impact.selectedCount).toBe(2270);
    expect(impact.selectedSizeMb).toBe(768);
    expect(impact.freedGb).toBeCloseTo(0.75, 2);
    expect(impact.projectedUsedGb).toBeCloseTo(13.05, 2);
    expect(impact.batchPlan.totalBatches).toBe(3);
  });

  it("computes days remaining until Gmail 30-day auto-purge and formats sizes", () => {
    expect(daysUntilAutoPurge(25)).toBe(5);
    expect(daysUntilAutoPurge(34)).toBe(0);
    expect(formatStorageMb(512)).toBe("512.0 MB");
    expect(formatStorageMb(1536)).toBe("1.50 GB");
  });
});

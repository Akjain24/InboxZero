import { describe, expect, it } from "vitest";
import {
  buildOverviewSnapshot,
  simulateCleanupSelection,
  type CleanerTabId,
} from "@/lib/overviewPlan";

describe("overviewPlan", () => {
  it("builds a complete 7-tool snapshot from existing sample datasets", () => {
    const snapshot = buildOverviewSnapshot();

    expect(snapshot.buckets).toHaveLength(7);
    expect(snapshot.unreadBacklogCount).toBeGreaterThan(0);
    expect(snapshot.totalRecoverableMb).toBeGreaterThan(0);
    expect(snapshot.staleOver90dCount).toBeGreaterThan(0);
    expect(snapshot.activeVipRulesCount).toBeGreaterThan(0);
    expect(snapshot.storageUsedGb).toBeLessThanOrEqual(snapshot.quotaGb);

    const vipBucket = snapshot.buckets.find((b) => b.id === "vip-shield");
    expect(vipBucket).toBeDefined();
    expect(vipBucket?.selectable).toBe(false);
    expect(vipBucket?.recoverableMb).toBe(0);
    expect(vipBucket?.destructive).toBe(false);
  });

  it("returns zero impact when no cleaner buckets are selected", () => {
    const snapshot = buildOverviewSnapshot();
    const sim = simulateCleanupSelection(
      snapshot.buckets,
      [],
      snapshot.storageUsedGb,
      snapshot.quotaGb
    );

    expect(sim.selectedBucketsCount).toBe(0);
    expect(sim.totalMessagesAffected).toBe(0);
    expect(sim.freedMb).toBe(0);
    expect(sim.freedGb).toBe(0);
    expect(sim.projectedUsedGb).toBe(Number(snapshot.storageUsedGb.toFixed(2)));
    expect(sim.batchPlan.totalBatches).toBe(0);
    expect(sim.combinedQueries).toEqual([]);
  });

  it("aggregates storage freed, batch counts, and deduplicated queries for selected buckets", () => {
    const snapshot = buildOverviewSnapshot();
    const selected: CleanerTabId[] = ["trash-spam", "attachments", "workbench", "top-senders"];
    const sim = simulateCleanupSelection(
      snapshot.buckets,
      selected,
      snapshot.storageUsedGb,
      snapshot.quotaGb
    );

    expect(sim.selectedBucketsCount).toBe(4);
    expect(sim.totalMessagesAffected).toBeGreaterThan(1000);
    expect(sim.freedMb).toBeGreaterThan(0);
    expect(sim.projectedUsedGb).toBeLessThan(snapshot.storageUsedGb);
    expect(sim.usagePercentAfter).toBeLessThan(sim.usagePercentBefore);
    expect(sim.batchPlan.totalBatches).toBe(Math.ceil(sim.totalMessagesAffected / 1000));
    // workbench and top-senders share the "is:unread -is:starred" query so it deduplicates
    expect(sim.combinedQueries).toEqual([
      "in:trash OR in:spam",
      "has:attachment larger:5M -is:starred",
      "is:unread -is:starred",
    ]);
  });

  it("ignores non-selectable vip-shield and clamps projected usage at zero", () => {
    const snapshot = buildOverviewSnapshot();
    const sim = simulateCleanupSelection(
      snapshot.buckets,
      ["vip-shield", "trash-spam"],
      0.1,
      15
    );

    expect(sim.selectedBucketsCount).toBe(1);
    expect(sim.projectedUsedGb).toBe(0);
    expect(sim.usagePercentAfter).toBe(0);
  });
});

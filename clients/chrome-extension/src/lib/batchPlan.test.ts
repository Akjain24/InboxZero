import { describe, expect, it } from "vitest";
import {
  buildGmailQuery,
  calculateBatchPlan,
  filterClusters,
  formatCount,
  formatSizeMb,
  type SenderCluster,
} from "@/lib/batchPlan";

const FIXTURES: SenderCluster[] = [
  {
    id: "a",
    senderName: "Alpha",
    senderEmail: "a@example.com",
    category: "Promotions",
    unreadCount: 1500,
    oldestDaysAgo: 120,
    totalSizeMb: 40,
    protectedVip: false,
  },
  {
    id: "b",
    senderName: "Beta",
    senderEmail: "b@example.com",
    category: "Updates",
    unreadCount: 0,
    oldestDaysAgo: 400,
    totalSizeMb: 10,
    protectedVip: false,
  },
  {
    id: "c",
    senderName: "Gamma",
    senderEmail: "c@example.com",
    category: "Updates",
    unreadCount: 250,
    oldestDaysAgo: 20,
    totalSizeMb: 5,
    protectedVip: true,
  },
];

describe("calculateBatchPlan", () => {
  it("returns zero plan for zero or invalid counts", () => {
    expect(calculateBatchPlan(0)).toEqual({
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    });
    expect(calculateBatchPlan(-5)).toEqual({
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    });
  });

  it("chunks into 1,000-ID batches and 500-ID list pages", () => {
    const exactThousand = calculateBatchPlan(1000);
    expect(exactThousand.totalBatches).toBe(1);
    expect(exactThousand.listPages).toBe(2);

    const overTwoThousand = calculateBatchPlan(2500);
    expect(overTwoThousand.totalBatches).toBe(3);
    expect(overTwoThousand.listPages).toBe(5);
    expect(overTwoThousand.estimatedSeconds).toBeGreaterThan(0);
  });
});

describe("buildGmailQuery", () => {
  it("builds default unread query with starred protection", () => {
    expect(
      buildGmailQuery({ category: "All", age: "all", protectStarred: true })
    ).toBe("is:unread -is:starred");
  });

  it("includes category, age, and optional sender filter", () => {
    expect(
      buildGmailQuery({
        category: "Promotions",
        age: "90d",
        protectStarred: false,
        senderEmail: "news@example.com",
      })
    ).toBe("is:unread category:promotions older_than:90d from:news@example.com");
  });

  it("appends VIP Shield exclusions without duplicating -is:starred", () => {
    expect(
      buildGmailQuery({
        category: "Updates",
        age: "30d",
        protectStarred: true,
        exclusions: ["-is:starred", "-category:primary", "-from:receipts@stripe.com"],
      })
    ).toBe(
      "is:unread category:updates older_than:30d -is:starred -category:primary -from:receipts@stripe.com"
    );
  });
});

describe("filterClusters & formatting", () => {
  it("excludes zero-unread clusters and applies category and age filters", () => {
    expect(filterClusters(FIXTURES, "All", "all").map((c) => c.id)).toEqual(["a", "c"]);
    expect(filterClusters(FIXTURES, "Promotions", "90d").map((c) => c.id)).toEqual(["a"]);
    expect(filterClusters(FIXTURES, "Updates", "30d")).toEqual([]);
  });

  it("formats counts and storage sizes cleanly", () => {
    expect(formatCount(14280)).toBe("14,280");
    expect(formatSizeMb(46.2)).toBe("46.2 MB");
    expect(formatSizeMb(1536)).toBe("1.5 GB");
  });
});

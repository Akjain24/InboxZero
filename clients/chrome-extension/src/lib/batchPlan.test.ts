import { describe, expect, it } from "vitest";
import {
  buildAttachmentQuery,
  buildGmailQuery,
  buildTrashSpamQuery,
  calculateBatchPlan,
  filterAttachmentItems,
  filterClusters,
  filterTrashSpamClusters,
  formatCount,
  formatSizeMb,
  type AttachmentItem,
  type SenderCluster,
  type TrashSpamCluster,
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

describe("Trash/Spam and Attachment query & filter helpers", () => {
  it("builds Trash/Spam queries matching backend scopes", () => {
    expect(buildTrashSpamQuery("all")).toBe("in:trash OR in:spam");
    expect(buildTrashSpamQuery("trash")).toBe("in:trash");
    expect(buildTrashSpamQuery("spam")).toBe("in:spam");
  });

  it("builds Attachment queries with optional starred protection", () => {
    expect(buildAttachmentQuery({ threshold: "5M", protectStarred: true })).toBe(
      "larger:5M -is:starred"
    );
    expect(buildAttachmentQuery({ threshold: "25M", protectStarred: false })).toBe(
      "larger:25M"
    );
  });

  it("filters Trash/Spam clusters by bucket and non-zero count", () => {
    const items: TrashSpamCluster[] = [
      { id: "t1", label: "T1", bucket: "trash", messageCount: 10, totalSizeMb: 5, oldestDaysAgo: 4 },
      { id: "s1", label: "S1", bucket: "spam", messageCount: 20, totalSizeMb: 8, oldestDaysAgo: 2 },
      { id: "t0", label: "T0", bucket: "trash", messageCount: 0, totalSizeMb: 0, oldestDaysAgo: 1 },
    ];
    expect(filterTrashSpamClusters(items, "all").map((c) => c.id)).toEqual(["t1", "s1"]);
    expect(filterTrashSpamClusters(items, "trash").map((c) => c.id)).toEqual(["t1"]);
    expect(filterTrashSpamClusters(items, "spam").map((c) => c.id)).toEqual(["s1"]);
  });

  it("filters Heavy Attachment items by size threshold and starred protection", () => {
    const items: AttachmentItem[] = [
      {
        id: "big",
        senderName: "A",
        subject: "Big",
        filename: "big.mp4",
        sizeMb: 28,
        ageDays: 30,
        starred: false,
        protectedKeep: false,
      },
      {
        id: "starred",
        senderName: "B",
        subject: "Tax",
        filename: "tax.pdf",
        sizeMb: 12,
        ageDays: 40,
        starred: true,
        protectedKeep: true,
      },
      {
        id: "small",
        senderName: "C",
        subject: "Small",
        filename: "small.pdf",
        sizeMb: 6,
        ageDays: 10,
        starred: false,
        protectedKeep: false,
      },
    ];
    expect(filterAttachmentItems(items, "5M", true).map((i) => i.id)).toEqual(["big", "small"]);
    expect(filterAttachmentItems(items, "10M", false).map((i) => i.id)).toEqual(["big", "starred"]);
    expect(filterAttachmentItems(items, "25M", true).map((i) => i.id)).toEqual(["big"]);
  });
});

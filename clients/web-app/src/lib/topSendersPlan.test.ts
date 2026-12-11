import { describe, expect, it } from "vitest";
import {
  buildSenderActionQuery,
  rankTopSenders,
  summarizeSenderSelection,
  type SenderLeaderboardEntry,
} from "@/lib/topSendersPlan";

const FIXTURE: SenderLeaderboardEntry[] = [
  {
    id: "amazon",
    email: "store-news@amazon.in",
    displayName: "Amazon Deals",
    category: "Promotions",
    totalCount: 3000,
    unreadCount: 2400,
    inboxCount: 2800,
    totalSizeMb: 120,
    protectedVip: false,
    sampleSubject: "Deals for you",
    latestDate: "2026-12-01",
  },
  {
    id: "github",
    email: "notifications@github.com",
    displayName: "GitHub",
    category: "Updates",
    totalCount: 4000,
    unreadCount: 3600,
    inboxCount: 1200,
    totalSizeMb: 80,
    protectedVip: false,
    sampleSubject: "[InboxZero] PR merged",
    latestDate: "2026-12-05",
  },
  {
    id: "stripe",
    email: "receipts@stripe.com",
    displayName: "Stripe",
    category: "Updates",
    totalCount: 200,
    unreadCount: 50,
    inboxCount: 200,
    totalSizeMb: 10,
    protectedVip: true,
    sampleSubject: "Invoice paid",
    latestDate: "2026-12-06",
  },
];

describe("topSendersPlan", () => {
  it("builds Gmail queries matching SenderCleanAction", () => {
    expect(buildSenderActionQuery("News@Example.com", "MARK_READ")).toBe(
      "from:news@example.com is:unread"
    );
    expect(buildSenderActionQuery("news@example.com", "ARCHIVE")).toBe(
      "from:news@example.com in:inbox"
    );
    expect(buildSenderActionQuery("news@example.com", "TRASH")).toBe(
      "from:news@example.com"
    );
  });

  it("ranks senders by scope count descending and computes share percent", () => {
    const unreadRanked = rankTopSenders(FIXTURE, "is:unread", "");
    expect(unreadRanked.map((s) => s.id)).toEqual(["github", "amazon", "stripe"]);
    expect(unreadRanked[0].rank).toBe(1);
    expect(unreadRanked[0].sharePercent).toBeCloseTo(59.5, 1);

    const inboxRanked = rankTopSenders(FIXTURE, "in:inbox", "");
    expect(inboxRanked.map((s) => s.id)).toEqual(["amazon", "github", "stripe"]);
  });

  it("excludes VIP-protected senders from selection summary", () => {
    const selected = new Set(["github", "stripe"]);
    const summary = summarizeSenderSelection(FIXTURE, selected, "MARK_READ");
    expect(summary.protectedCount).toBe(1);
    expect(summary.selectedSendersCount).toBe(1);
    expect(summary.affectedMessages).toBe(3600);
    expect(summary.batchPlan.totalBatches).toBe(4);
  });
});

import { describe, expect, it } from "vitest";
import {
  buildTopSendersQuery,
  parseFromHeader,
  rankTopSenders,
  summarizeSenderSelection,
  type SenderLeaderboardEntry,
} from "@/lib/topSendersPlan";

const FIXTURES: SenderLeaderboardEntry[] = [
  {
    id: "github",
    email: "notifications@github.com",
    displayName: "GitHub Notifications",
    category: "Updates",
    totalCount: 1500,
    unreadCount: 1200,
    inboxCount: 600,
    totalSizeMb: 30,
    protectedVip: false,
    sampleSubject: "PR merged on main",
  },
  {
    id: "amazon",
    email: "store-news@amazon.in",
    displayName: "Amazon Deals",
    category: "Promotions",
    totalCount: 900,
    unreadCount: 900,
    inboxCount: 800,
    totalSizeMb: 45,
    protectedVip: false,
    sampleSubject: "Price drop alert",
  },
  {
    id: "stripe",
    email: "receipts@stripe.com",
    displayName: "Stripe Billing",
    category: "Primary",
    totalCount: 300,
    unreadCount: 100,
    inboxCount: 250,
    totalSizeMb: 6,
    protectedVip: true,
    sampleSubject: "Payment receipt",
  },
];

describe("parseFromHeader", () => {
  it("extracts quoted display name and lowercase email", () => {
    expect(parseFromHeader('"GitHub Notifications" <Notifications@GitHub.COM>')).toEqual({
      email: "notifications@github.com",
      displayName: "GitHub Notifications",
    });
  });

  it("handles bare addresses and blank headers", () => {
    expect(parseFromHeader("alerts@example.com")).toEqual({
      email: "alerts@example.com",
      displayName: "",
    });
    expect(parseFromHeader("   ")).toEqual({
      email: "(unknown)",
      displayName: "",
    });
  });
});

describe("buildTopSendersQuery", () => {
  it("builds single-sender and multi-sender OR queries with action qualifiers", () => {
    expect(
      buildTopSendersQuery({
        senderEmails: ["store-news@amazon.in"],
        action: "MARK_READ",
        protectStarred: true,
      })
    ).toBe("from:store-news@amazon.in is:unread -is:starred");

    expect(
      buildTopSendersQuery({
        senderEmails: ["notifications@github.com", "store-news@amazon.in"],
        action: "ARCHIVE",
        protectStarred: false,
      })
    ).toBe("(from:notifications@github.com OR from:store-news@amazon.in) in:inbox");

    expect(
      buildTopSendersQuery({
        senderEmails: ["store-news@amazon.in"],
        action: "TRASH",
        protectStarred: true,
      })
    ).toBe("from:store-news@amazon.in -is:starred");
  });

  it("returns empty string when no valid sender emails exist", () => {
    expect(
      buildTopSendersQuery({
        senderEmails: ["(unknown)", "bad email"],
        action: "MARK_READ",
        protectStarred: true,
      })
    ).toBe("");
  });
});

describe("rankTopSenders & summarizeSenderSelection", () => {
  it("ranks senders by scope count and excludes VIPs from selection totals", () => {
    const ranked = rankTopSenders(FIXTURES, "in:inbox", "");
    expect(ranked.map((s) => s.id)).toEqual(["amazon", "github", "stripe"]);
    expect(ranked[0].rank).toBe(1);

    const summary = summarizeSenderSelection(
      FIXTURES,
      new Set(["github", "stripe"]),
      "MARK_READ"
    );
    expect(summary.selectedSendersCount).toBe(1);
    expect(summary.affectedMessages).toBe(1200);
    expect(summary.protectedCount).toBe(1);
    expect(summary.batchPlan.totalBatches).toBe(2);
  });
});

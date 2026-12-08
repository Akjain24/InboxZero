import { describe, expect, it } from "vitest";
import {
  buildExclusionQuery,
  evaluateEmailProtection,
  normalizeRulePattern,
  summarizeShieldCoverage,
  type ShieldCheckEmail,
  type ShieldGuards,
  type WhitelistRule,
} from "./vipShield";

const DEFAULT_GUARDS: ShieldGuards = {
  protectStarred: true,
  protectPrimary: true,
  protectRepliedThreads: true,
};

const SAMPLE_EMAILS: ShieldCheckEmail[] = [
  {
    id: "stripe",
    senderName: "Stripe Billing",
    senderEmail: "receipts@stripe.com",
    senderDomain: "stripe.com",
    subject: "Invoice #1049 paid",
    category: "Primary",
    unreadCount: 420,
    starred: true,
    hasReplied: false,
  },
  {
    id: "hdfc",
    senderName: "HDFC Bank Alerts",
    senderEmail: "alerts@hdfcbank.net",
    senderDomain: "hdfcbank.net",
    subject: "OTP for your transaction",
    category: "Updates",
    unreadCount: 185,
    starred: false,
    hasReplied: false,
  },
  {
    id: "amazon",
    senderName: "Amazon Deals",
    senderEmail: "store-news@amazon.in",
    senderDomain: "amazon.in",
    subject: "Lightning Deals on keyboards",
    category: "Promotions",
    unreadCount: 2450,
    starred: false,
    hasReplied: false,
  },
];

describe("normalizeRulePattern", () => {
  it("normalizes valid sender, domain, and keyword patterns", () => {
    expect(normalizeRulePattern("sender", "  Receipts@Stripe.COM ")).toEqual({
      ok: true,
      pattern: "receipts@stripe.com",
    });
    expect(normalizeRulePattern("domain", "@HDFCBank.net")).toEqual({
      ok: true,
      pattern: "hdfcbank.net",
    });
    expect(normalizeRulePattern("keyword", ' "Tax Invoice" ')).toEqual({
      ok: true,
      pattern: "Tax Invoice",
    });
  });

  it("rejects malformed sender emails, domains, and short keywords", () => {
    expect(normalizeRulePattern("sender", "not-an-email").ok).toBe(false);
    expect(normalizeRulePattern("domain", "localhost").ok).toBe(false);
    expect(normalizeRulePattern("keyword", "a").ok).toBe(false);
  });
});

describe("evaluateEmailProtection", () => {
  it("protects messages matching global guards and active rules", () => {
    const rules: WhitelistRule[] = [
      { id: "r1", type: "domain", pattern: "hdfcbank.net", active: true },
      { id: "r2", type: "keyword", pattern: "OTP", active: true },
      { id: "r3", type: "sender", pattern: "store-news@amazon.in", active: false },
    ];

    const hdfcResult = evaluateEmailProtection(SAMPLE_EMAILS[1], rules, DEFAULT_GUARDS);
    expect(hdfcResult.protected).toBe(true);
    expect(hdfcResult.reasons).toEqual(["Domain @hdfcbank.net", 'Keyword "OTP"']);

    const amazonResult = evaluateEmailProtection(SAMPLE_EMAILS[2], rules, DEFAULT_GUARDS);
    expect(amazonResult.protected).toBe(false);
    expect(amazonResult.reasons).toEqual([]);
  });

  it("matches subdomains for domain rules", () => {
    const rules: WhitelistRule[] = [
      { id: "r1", type: "domain", pattern: "github.com", active: true },
    ];
    const subEmail: ShieldCheckEmail = {
      ...SAMPLE_EMAILS[2],
      senderEmail: "noreply@mailer.github.com",
      senderDomain: "mailer.github.com",
    };
    expect(evaluateEmailProtection(subEmail, rules, {
      protectStarred: false,
      protectPrimary: false,
      protectRepliedThreads: false,
    }).protected).toBe(true);
  });
});

describe("buildExclusionQuery & summarizeShieldCoverage", () => {
  it("generates Gmail exclusion tokens and accurate coverage counts", () => {
    const rules: WhitelistRule[] = [
      { id: "r1", type: "sender", pattern: "receipts@stripe.com", active: true },
      { id: "r2", type: "domain", pattern: "hdfcbank.net", active: true },
      { id: "r3", type: "keyword", pattern: "Tax Invoice", active: true },
      { id: "r4", type: "keyword", pattern: "Paused", active: false },
    ];

    expect(buildExclusionQuery(rules, DEFAULT_GUARDS)).toBe(
      '-is:starred -category:primary -from:receipts@stripe.com -from:@hdfcbank.net -subject:"Tax Invoice"'
    );

    const summary = summarizeShieldCoverage(SAMPLE_EMAILS, rules, DEFAULT_GUARDS);
    expect(summary.totalUnread).toBe(3055);
    expect(summary.protectedUnread).toBe(605);
    expect(summary.cleanableUnread).toBe(2450);
    expect(summary.protectedClusters).toBe(2);
    expect(summary.activeRuleCount).toBe(3);
    expect(summary.ruleMatchCounts.r1).toBe(420);
    expect(summary.ruleMatchCounts.r2).toBe(185);
  });
});

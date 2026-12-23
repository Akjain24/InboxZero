import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildExclusionQuery,
  DEFAULT_SHIELD_CONFIG,
  isSenderProtectedByShield,
  loadShieldConfig,
  normalizeRulePattern,
  resetShieldConfig,
  sanitizeShieldConfig,
  saveShieldConfig,
  SHIELD_STORAGE_KEY,
  type VipShieldConfig,
} from "@/lib/vipShield";

describe("normalizeRulePattern", () => {
  it("normalizes valid sender emails, domains, and keywords", () => {
    expect(normalizeRulePattern("sender", "  Receipts@Stripe.COM ")).toEqual({
      ok: true,
      pattern: "receipts@stripe.com",
    });
    expect(normalizeRulePattern("domain", "@HDFCBank.Net ")).toEqual({
      ok: true,
      pattern: "hdfcbank.net",
    });
    expect(normalizeRulePattern("keyword", ' "Flight Ticket" ')).toEqual({
      ok: true,
      pattern: "Flight Ticket",
    });
  });

  it("rejects invalid sender, domain, and short keyword inputs", () => {
    expect(normalizeRulePattern("sender", "not-an-email").ok).toBe(false);
    expect(normalizeRulePattern("domain", "localhost").ok).toBe(false);
    expect(normalizeRulePattern("domain", ".bad..domain").ok).toBe(false);
    expect(normalizeRulePattern("keyword", "a").ok).toBe(false);
  });
});

describe("buildExclusionQuery & matching", () => {
  it("builds Gmail negative operators matching WhitelistConfig semantics", () => {
    const config: VipShieldConfig = {
      guards: { protectStarred: true, protectPrimary: true },
      rules: [
        { id: "1", type: "sender", pattern: "boss@company.com", active: true },
        { id: "2", type: "domain", pattern: "hdfcbank.net", active: true },
        { id: "3", type: "keyword", pattern: "Tax Return", active: true },
        { id: "4", type: "keyword", pattern: "Paused", active: false },
      ],
    };

    expect(buildExclusionQuery(config)).toBe(
      '-is:starred -category:primary -from:boss@company.com -from:@hdfcbank.net -subject:"Tax Return"'
    );
  });

  it("protects exact senders and subdomains only for active rules", () => {
    const config: VipShieldConfig = {
      guards: { protectStarred: true, protectPrimary: false },
      rules: [
        { id: "1", type: "sender", pattern: "receipts@stripe.com", active: true },
        { id: "2", type: "domain", pattern: "hdfcbank.net", active: true },
        { id: "3", type: "sender", pattern: "paused@example.com", active: false },
      ],
    };

    expect(isSenderProtectedByShield("Receipts@Stripe.com", config)).toBe(true);
    expect(isSenderProtectedByShield("alerts@mail.hdfcbank.net", config)).toBe(true);
    expect(isSenderProtectedByShield("paused@example.com", config)).toBe(false);
    expect(isSenderProtectedByShield("news@github.com", config)).toBe(false);
  });
});

describe("sanitizeShieldConfig & persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("drops malformed entries and deduplicates stored rules", () => {
    const sanitized = sanitizeShieldConfig({
      guards: { protectStarred: false, protectPrimary: "invalid" },
      rules: [
        { id: "a", type: "sender", pattern: "VIP@Company.com", active: true },
        { id: "b", type: "sender", pattern: "vip@company.com", active: false },
        { id: "c", type: "domain", pattern: "bad", active: true },
      ],
    });

    expect(sanitized.guards).toEqual({
      protectStarred: false,
      protectPrimary: DEFAULT_SHIELD_CONFIG.guards.protectPrimary,
    });
    expect(sanitized.rules).toEqual([
      { id: "a", type: "sender", pattern: "vip@company.com", active: true },
    ]);
  });

  it("persists and reloads config via chrome.storage.local when available", async () => {
    const store: Record<string, unknown> = {};
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(store, items);
          }),
        },
      },
    });

    const custom: VipShieldConfig = {
      guards: { protectStarred: false, protectPrimary: true },
      rules: [{ id: "r1", type: "domain", pattern: "gov.in", active: true }],
    };

    expect(await saveShieldConfig(custom)).toBe("chrome");
    expect(store[SHIELD_STORAGE_KEY]).toEqual(custom);

    const loaded = await loadShieldConfig();
    expect(loaded).toEqual({ config: custom, source: "chrome" });

    const reset = await resetShieldConfig();
    expect(reset).toEqual(DEFAULT_SHIELD_CONFIG);
  });

  it("falls back to window.localStorage in browser preview mode", async () => {
    const map = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          map.set(key, value);
        },
      },
    });

    const custom: VipShieldConfig = {
      guards: { protectStarred: true, protectPrimary: false },
      rules: [{ id: "r2", type: "keyword", pattern: "Boarding Pass", active: true }],
    };

    expect(await saveShieldConfig(custom)).toBe("local");
    expect(await loadShieldConfig()).toEqual({ config: custom, source: "local" });
  });
});

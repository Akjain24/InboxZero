export type WhitelistRuleType = "sender" | "domain" | "keyword";

export interface WhitelistRule {
  id: string;
  type: WhitelistRuleType;
  pattern: string;
  active: boolean;
}

export interface ShieldGuards {
  protectStarred: boolean;
  protectPrimary: boolean;
}

export interface VipShieldConfig {
  guards: ShieldGuards;
  rules: WhitelistRule[];
}

export type ShieldStorageSource = "chrome" | "local" | "default";

export const SHIELD_STORAGE_KEY = "inboxzero.vipShield.v1";

export const DEFAULT_SHIELD_CONFIG: VipShieldConfig = {
  guards: {
    protectStarred: true,
    protectPrimary: true,
  },
  rules: [
    {
      id: "rule-stripe",
      type: "sender",
      pattern: "receipts@stripe.com",
      active: true,
    },
    {
      id: "rule-bank",
      type: "domain",
      pattern: "hdfcbank.net",
      active: true,
    },
    {
      id: "rule-invoice",
      type: "keyword",
      pattern: "Invoice",
      active: true,
    },
  ],
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_PATTERN = /^[a-z0-9.-]+\.[a-z]{2,}$/;

/** Validates and normalizes a VIP sender, domain, or subject keyword. */
export function normalizeRulePattern(
  type: WhitelistRuleType,
  rawInput: string
): { ok: true; pattern: string } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a sender address, domain, or keyword." };
  }

  if (type === "sender") {
    const email = trimmed.toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      return { ok: false, error: "Enter a valid email address (e.g. receipts@stripe.com)." };
    }
    return { ok: true, pattern: email };
  }

  if (type === "domain") {
    const domain = trimmed.replace(/^@+/, "").toLowerCase();
    if (
      !DOMAIN_PATTERN.test(domain) ||
      domain.startsWith(".") ||
      domain.endsWith(".") ||
      domain.includes("..")
    ) {
      return { ok: false, error: "Enter a valid domain (e.g. hdfcbank.net)." };
    }
    return { ok: true, pattern: domain };
  }

  const keyword = trimmed.replace(/["']/g, "").trim();
  if (keyword.length < 2) {
    return { ok: false, error: "Keyword must be at least 2 characters." };
  }
  if (keyword.length > 60) {
    return { ok: false, error: "Keyword must be 60 characters or fewer." };
  }
  return { ok: true, pattern: keyword };
}

/** Builds individual Gmail negative search operators from active shield guards and rules. */
export function buildExclusionTokens(config: VipShieldConfig): string[] {
  const tokens: string[] = [];

  if (config.guards.protectStarred) {
    tokens.push("-is:starred");
  }
  if (config.guards.protectPrimary) {
    tokens.push("-category:primary");
  }

  for (const rule of config.rules) {
    if (!rule.active) continue;
    if (rule.type === "sender") {
      tokens.push(`-from:${rule.pattern}`);
    } else if (rule.type === "domain") {
      tokens.push(`-from:@${rule.pattern}`);
    } else {
      const escaped = rule.pattern.replace(/"/g, "");
      tokens.push(escaped.includes(" ") ? `-subject:"${escaped}"` : `-subject:${escaped}`);
    }
  }

  return tokens;
}

export function buildExclusionQuery(config: VipShieldConfig): string {
  return buildExclusionTokens(config).join(" ");
}

/** Returns whether a sender email matches an active sender or domain rule. */
export function isSenderProtectedByShield(
  senderEmail: string,
  config: VipShieldConfig
): boolean {
  const email = senderEmail.trim().toLowerCase();
  if (!email) return false;
  const atIndex = email.indexOf("@");
  const domain = atIndex >= 0 ? email.slice(atIndex + 1) : "";

  return config.rules.some((rule) => {
    if (!rule.active) return false;
    const pattern = rule.pattern.toLowerCase();
    if (rule.type === "sender") {
      return email === pattern;
    }
    if (rule.type === "domain") {
      return domain.length > 0 && (domain === pattern || domain.endsWith(`.${pattern}`));
    }
    return false;
  });
}

function cloneDefaultConfig(): VipShieldConfig {
  return {
    guards: { ...DEFAULT_SHIELD_CONFIG.guards },
    rules: DEFAULT_SHIELD_CONFIG.rules.map((rule) => ({ ...rule })),
  };
}

export function sanitizeShieldConfig(raw: unknown): VipShieldConfig {
  if (!raw || typeof raw !== "object") {
    return cloneDefaultConfig();
  }

  const record = raw as Record<string, unknown>;
  const rawGuards =
    record.guards && typeof record.guards === "object"
      ? (record.guards as Record<string, unknown>)
      : {};

  const guards: ShieldGuards = {
    protectStarred:
      typeof rawGuards.protectStarred === "boolean"
        ? rawGuards.protectStarred
        : DEFAULT_SHIELD_CONFIG.guards.protectStarred,
    protectPrimary:
      typeof rawGuards.protectPrimary === "boolean"
        ? rawGuards.protectPrimary
        : DEFAULT_SHIELD_CONFIG.guards.protectPrimary,
  };

  if (!Array.isArray(record.rules)) {
    return {
      guards,
      rules: DEFAULT_SHIELD_CONFIG.rules.map((rule) => ({ ...rule })),
    };
  }

  const rules: WhitelistRule[] = [];
  const seen = new Set<string>();

  for (const item of record.rules) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (entry.type !== "sender" && entry.type !== "domain" && entry.type !== "keyword") {
      continue;
    }
    if (typeof entry.pattern !== "string") continue;

    const normalized = normalizeRulePattern(entry.type, entry.pattern);
    if (!normalized.ok) continue;

    const dedupeKey = `${entry.type}:${normalized.pattern.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    rules.push({
      id:
        typeof entry.id === "string" && entry.id.trim().length > 0
          ? entry.id
          : `rule-${rules.length + 1}`,
      type: entry.type,
      pattern: normalized.pattern,
      active: typeof entry.active === "boolean" ? entry.active : true,
    });
  }

  return { guards, rules };
}

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.storage !== "undefined" &&
    typeof chrome.storage.local !== "undefined"
  );
}

/** Loads saved VIP Shield config from chrome.storage.local or browser localStorage. */
export async function loadShieldConfig(): Promise<{
  config: VipShieldConfig;
  source: ShieldStorageSource;
}> {
  if (hasChromeStorage()) {
    try {
      const stored = await chrome.storage.local.get(SHIELD_STORAGE_KEY);
      if (stored && SHIELD_STORAGE_KEY in stored && stored[SHIELD_STORAGE_KEY] !== undefined) {
        return {
          config: sanitizeShieldConfig(stored[SHIELD_STORAGE_KEY]),
          source: "chrome",
        };
      }
      return { config: cloneDefaultConfig(), source: "chrome" };
    } catch {
      return { config: cloneDefaultConfig(), source: "default" };
    }
  }

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(SHIELD_STORAGE_KEY);
      if (raw) {
        return {
          config: sanitizeShieldConfig(JSON.parse(raw)),
          source: "local",
        };
      }
      return { config: cloneDefaultConfig(), source: "local" };
    }
  } catch {
    return { config: cloneDefaultConfig(), source: "default" };
  }

  return { config: cloneDefaultConfig(), source: "default" };
}

export async function saveShieldConfig(
  config: VipShieldConfig
): Promise<"chrome" | "local" | "memory"> {
  const sanitized = sanitizeShieldConfig(config);

  if (hasChromeStorage()) {
    try {
      await chrome.storage.local.set({ [SHIELD_STORAGE_KEY]: sanitized });
      return "chrome";
    } catch {
      return "memory";
    }
  }

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(SHIELD_STORAGE_KEY, JSON.stringify(sanitized));
      return "local";
    }
  } catch {
    return "memory";
  }

  return "memory";
}

export async function resetShieldConfig(): Promise<VipShieldConfig> {
  const fresh = cloneDefaultConfig();
  await saveShieldConfig(fresh);
  return fresh;
}

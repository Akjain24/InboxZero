import type { MailCategory } from "@/data/sampleInbox";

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
  protectRepliedThreads: boolean;
}

export interface ShieldCheckEmail {
  id: string;
  senderName: string;
  senderEmail: string;
  senderDomain: string;
  subject: string;
  category: MailCategory;
  unreadCount: number;
  starred: boolean;
  hasReplied: boolean;
}

export interface ProtectionEvaluation {
  protected: boolean;
  reasons: string[];
  matchedRuleIds: string[];
}

export interface ShieldCoverageSummary {
  totalUnread: number;
  protectedUnread: number;
  cleanableUnread: number;
  protectedClusters: number;
  activeRuleCount: number;
  ruleMatchCounts: Record<string, number>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_PATTERN = /^[a-z0-9.-]+\.[a-z]{2,}$/;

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
    if (!DOMAIN_PATTERN.test(domain) || domain.startsWith(".") || domain.endsWith(".")) {
      return { ok: false, error: "Enter a valid domain (e.g. hdfcbank.net)." };
    }
    return { ok: true, pattern: domain };
  }

  const keyword = trimmed.replace(/^["']+|["']+$/g, "").trim();
  if (keyword.length < 2) {
    return { ok: false, error: "Keyword must be at least 2 characters." };
  }
  if (keyword.length > 60) {
    return { ok: false, error: "Keyword must be 60 characters or fewer." };
  }
  return { ok: true, pattern: keyword };
}

export function matchesWhitelistRule(rule: WhitelistRule, email: ShieldCheckEmail): boolean {
  if (!rule.active) return false;
  const pattern = rule.pattern.toLowerCase();

  if (rule.type === "sender") {
    return email.senderEmail.toLowerCase() === pattern;
  }
  if (rule.type === "domain") {
    const domain = email.senderDomain.toLowerCase();
    return domain === pattern || domain.endsWith(`.${pattern}`);
  }
  return email.subject.toLowerCase().includes(pattern);
}

export function evaluateEmailProtection(
  email: ShieldCheckEmail,
  rules: WhitelistRule[],
  guards: ShieldGuards
): ProtectionEvaluation {
  const reasons: string[] = [];
  const matchedRuleIds: string[] = [];

  if (guards.protectStarred && email.starred) {
    reasons.push("Starred");
  }
  if (guards.protectPrimary && email.category === "Primary") {
    reasons.push("Primary tab");
  }
  if (guards.protectRepliedThreads && email.hasReplied) {
    reasons.push("Replied thread");
  }

  for (const rule of rules) {
    if (matchesWhitelistRule(rule, email)) {
      matchedRuleIds.push(rule.id);
      if (rule.type === "sender") {
        reasons.push(`Sender ${rule.pattern}`);
      } else if (rule.type === "domain") {
        reasons.push(`Domain @${rule.pattern}`);
      } else {
        reasons.push(`Keyword "${rule.pattern}"`);
      }
    }
  }

  return {
    protected: reasons.length > 0,
    reasons,
    matchedRuleIds,
  };
}

export function buildExclusionQuery(rules: WhitelistRule[], guards: ShieldGuards): string {
  const tokens: string[] = [];

  if (guards.protectStarred) {
    tokens.push("-is:starred");
  }
  if (guards.protectPrimary) {
    tokens.push("-category:primary");
  }

  for (const rule of rules) {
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

  return tokens.join(" ");
}

export function summarizeShieldCoverage(
  emails: ShieldCheckEmail[],
  rules: WhitelistRule[],
  guards: ShieldGuards
): ShieldCoverageSummary {
  let totalUnread = 0;
  let protectedUnread = 0;
  let protectedClusters = 0;
  const ruleMatchCounts: Record<string, number> = {};

  for (const rule of rules) {
    ruleMatchCounts[rule.id] = 0;
  }

  for (const email of emails) {
    totalUnread += email.unreadCount;
    const evaluation = evaluateEmailProtection(email, rules, guards);
    if (evaluation.protected) {
      protectedUnread += email.unreadCount;
      protectedClusters += 1;
    }
    for (const ruleId of evaluation.matchedRuleIds) {
      ruleMatchCounts[ruleId] = (ruleMatchCounts[ruleId] ?? 0) + email.unreadCount;
    }
  }

  return {
    totalUnread,
    protectedUnread,
    cleanableUnread: Math.max(0, totalUnread - protectedUnread),
    protectedClusters,
    activeRuleCount: rules.filter((r) => r.active).length,
    ruleMatchCounts,
  };
}

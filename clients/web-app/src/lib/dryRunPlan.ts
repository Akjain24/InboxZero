import { calculateBatchPlan, formatCount, type BatchPlan } from "@/lib/batchPlan";
import type { SampleDryRunRecord } from "@/data/sampleDryRun";

/**
 * Mirrors com.gmailcleaner.features.dryrun.DryRunService constants and record shapes.
 */
export const DEFAULT_DRY_RUN_QUERY = "is:unread";
export const DEFAULT_SAMPLE_LIMIT = 5;
export const MAX_SAMPLE_LIMIT = 20;
export const PREVIEW_HEADERS = ["From", "Subject", "Date"] as const;

export interface EmailPreview {
  id: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface DryRunPreviewItem extends EmailPreview {
  unread: boolean;
  starred: boolean;
  category: SampleDryRunRecord["category"];
  folder: SampleDryRunRecord["folder"];
  ageDays: number;
  sizeMb: number;
  matchWeight: number;
}

export interface DryRunResult {
  query: string;
  matchedCount: number;
  samples: DryRunPreviewItem[];
  elapsedMs: number;
}

export interface DryRunPreset {
  id: string;
  label: string;
  query: string;
  description: string;
}

export interface QueryOperatorToken {
  raw: string;
  kind: "exclusion" | "scope" | "filter" | "connector";
}

export const DRY_RUN_PRESETS: DryRunPreset[] = [
  {
    id: "unread",
    label: "Unread inbox",
    query: "is:unread",
    description: "Default DryRunService query across unread messages.",
  },
  {
    id: "promotions",
    label: "Unread promotions",
    query: "is:unread category:promotions",
    description: "Promotional mail excluding Primary and Updates.",
  },
  {
    id: "older-90d",
    label: "Older than 90d",
    query: "older_than:90d -is:starred",
    description: "Aged messages while keeping starred threads safe.",
  },
  {
    id: "heavy-5m",
    label: "Attachments > 5 MB",
    query: "larger:5M",
    description: "Storage-heavy threads matching Day 7 threshold.",
  },
  {
    id: "trash-spam",
    label: "Trash & Spam",
    query: "in:trash OR in:spam",
    description: "Messages already queued in Trash or Spam.",
  },
  {
    id: "vip-shield",
    label: "VIP-shielded unread",
    query: "is:unread -is:starred -category:primary",
    description: "Unread mail outside Primary tab with starred mail protected.",
  },
];

export function normalizeDryRunQuery(rawQuery: string): string {
  return rawQuery.trim().replace(/\s+/g, " ");
}

export function clampSampleLimit(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_SAMPLE_LIMIT;
  return Math.max(0, Math.min(MAX_SAMPLE_LIMIT, Math.floor(limit)));
}

function parseAgeDaysToken(raw: string): number | null {
  const match = /^(\d+)([dmy])$/i.exec(raw);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "d") return amount;
  if (unit === "m") return amount * 30;
  return amount * 365;
}

function parseSizeMbToken(raw: string): number | null {
  const match = /^(\d+(?:\.\d+)?)([mk])$/i.exec(raw);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  return unit === "m" ? amount : amount / 1024;
}

function tokenizeClause(clause: string): string[] {
  const tokens: string[] = [];
  const regex = /[^\s"]+|"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(clause)) !== null) {
    tokens.push(match[1] ?? match[0]);
  }
  return tokens;
}

function matchesSingleTerm(record: SampleDryRunRecord, term: string): boolean {
  const lower = term.toLowerCase();

  if (lower === "is:unread") return record.unread;
  if (lower === "-is:unread") return !record.unread;
  if (lower === "is:starred") return record.starred;
  if (lower === "-is:starred") return !record.starred;
  if (lower === "in:anywhere") return true;
  if (lower === "in:inbox") return record.folder === "inbox";
  if (lower === "in:trash") return record.folder === "trash";
  if (lower === "in:spam") return record.folder === "spam";

  if (lower.startsWith("category:")) {
    return record.category === lower.slice("category:".length);
  }
  if (lower.startsWith("-category:")) {
    return record.category !== lower.slice("-category:".length);
  }
  if (lower.startsWith("older_than:")) {
    const minDays = parseAgeDaysToken(lower.slice("older_than:".length));
    return minDays === null ? true : record.ageDays > minDays;
  }
  if (lower.startsWith("larger:")) {
    const minMb = parseSizeMbToken(lower.slice("larger:".length));
    return minMb === null ? true : record.sizeMb >= minMb;
  }
  if (lower.startsWith("from:")) {
    const target = lower.slice("from:".length).replace(/^["']|["']$/g, "");
    return record.from.toLowerCase().includes(target);
  }
  if (lower.startsWith("-from:")) {
    const target = lower.slice("-from:".length).replace(/^["']|["']$/g, "");
    return !record.from.toLowerCase().includes(target);
  }

  const hay = `${record.from} ${record.subject} ${record.snippet}`.toLowerCase();
  return hay.includes(lower);
}

export function matchesDryRunQuery(record: SampleDryRunRecord, query: string): boolean {
  const clean = normalizeDryRunQuery(query);
  if (!clean) return false;

  const branches = clean.split(/\s+OR\s+/).filter((branch) => branch.trim().length > 0);
  if (branches.length === 0) return false;

  return branches.some((branch) => {
    const terms = tokenizeClause(branch);
    return terms.length > 0 && terms.every((term) => matchesSingleTerm(record, term));
  });
}

export function evaluateDryRun(
  rawQuery: string,
  records: SampleDryRunRecord[],
  sampleLimit = DEFAULT_SAMPLE_LIMIT
): DryRunResult {
  const query = normalizeDryRunQuery(rawQuery);
  if (!query) {
    throw new Error("Enter a Gmail search query before running a dry-run.");
  }

  const limit = clampSampleLimit(sampleLimit);
  const matched = records.filter((record) => matchesDryRunQuery(record, query));
  const matchedCount = matched.reduce((sum, record) => sum + record.matchWeight, 0);
  const samples: DryRunPreviewItem[] = matched.slice(0, limit).map((record) => ({
    id: record.id,
    from: record.from,
    subject: record.subject,
    date: record.date,
    snippet: record.snippet,
    unread: record.unread,
    starred: record.starred,
    category: record.category,
    folder: record.folder,
    ageDays: record.ageDays,
    sizeMb: record.sizeMb,
    matchWeight: record.matchWeight,
  }));

  const elapsedMs = matchedCount === 0 ? 95 : Math.min(480, 110 + samples.length * 18);

  return {
    query,
    matchedCount,
    samples,
    elapsedMs,
  };
}

export function parseQueryOperators(rawQuery: string): QueryOperatorToken[] {
  const clean = normalizeDryRunQuery(rawQuery);
  if (!clean) return [];

  return clean.split(" ").map((raw) => {
    if (raw === "OR") {
      return { raw, kind: "connector" };
    }
    if (raw.startsWith("-")) {
      return { raw, kind: "exclusion" };
    }
    if (raw.startsWith("in:") || raw.startsWith("category:")) {
      return { raw, kind: "scope" };
    }
    return { raw, kind: "filter" };
  });
}

export function summarizeDryRunPlan(matchedCount: number): BatchPlan & { formattedCount: string } {
  const plan = calculateBatchPlan(matchedCount);
  return {
    ...plan,
    formattedCount: formatCount(plan.totalMessages),
  };
}

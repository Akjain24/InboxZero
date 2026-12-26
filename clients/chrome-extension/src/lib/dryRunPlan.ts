import { calculateBatchPlan, formatCount, type BatchPlan } from "@/lib/batchPlan";

export const DEFAULT_DRY_RUN_QUERY = "is:unread";
export const DEFAULT_SAMPLE_LIMIT = 5;

export interface EmailPreview {
  id: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface DryRunResult {
  query: string;
  matchedCount: number;
  samples: EmailPreview[];
  elapsedMs: number;
}

export interface SampleDryRunRecord extends EmailPreview {
  unread: boolean;
  starred: boolean;
  category: "primary" | "promotions" | "social" | "updates";
  folder: "inbox" | "trash" | "spam";
  ageDays: number;
  sizeMb: number;
  matchWeight: number;
}

export interface DryRunPreset {
  id: string;
  label: string;
  query: string;
}

export const DRY_RUN_PRESETS: DryRunPreset[] = [
  { id: "unread", label: "Unread", query: "is:unread" },
  { id: "promo", label: "Promotions", query: "is:unread category:promotions" },
  { id: "old", label: "Older 90d", query: "older_than:90d -is:starred" },
  { id: "heavy", label: "Larger 5M", query: "larger:5M" },
  { id: "trash-spam", label: "Trash & Spam", query: "in:trash OR in:spam" },
];

export function normalizeDryRunQuery(rawQuery: string): string {
  return rawQuery.trim();
}

export function clampSampleLimit(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_SAMPLE_LIMIT;
  return Math.max(0, Math.min(10, Math.floor(limit)));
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
    return minDays === null ? true : record.ageDays >= minDays;
  }
  if (lower.startsWith("larger:")) {
    const minMb = parseSizeMbToken(lower.slice("larger:".length));
    return minMb === null ? true : record.sizeMb >= minMb;
  }
  if (lower.startsWith("from:")) {
    const target = lower.slice("from:".length).replace(/^["']|["']$/g, "");
    return record.from.toLowerCase().includes(target);
  }

  const hay = `${record.from} ${record.subject} ${record.snippet}`.toLowerCase();
  return hay.includes(lower);
}

function matchesAndClause(record: SampleDryRunRecord, clause: string): boolean {
  const tokens = clause.trim().split(/\s+/).filter(Boolean);
  return tokens.every((token) => matchesSingleTerm(record, token));
}

export function matchesPreviewQuery(record: SampleDryRunRecord, query: string): boolean {
  const clean = normalizeDryRunQuery(query);
  if (!clean) return false;
  const branches = clean.split(/\s+OR\s+/).filter((branch) => branch.trim().length > 0);
  if (branches.length === 0) return false;
  return branches.some((branch) => matchesAndClause(record, branch));
}

export function evaluateSampleDryRun(
  rawQuery: string,
  records: SampleDryRunRecord[],
  sampleLimit = DEFAULT_SAMPLE_LIMIT
): DryRunResult {
  const query = normalizeDryRunQuery(rawQuery);
  if (!query) {
    throw new Error("Enter a Gmail search query before running a dry-run.");
  }

  const limit = clampSampleLimit(sampleLimit);
  const matched = records.filter((record) => matchesPreviewQuery(record, query));
  const matchedCount = matched.reduce((sum, record) => sum + record.matchWeight, 0);
  const samples: EmailPreview[] = matched.slice(0, limit).map(({ id, from, subject, date, snippet }) => ({
    id,
    from,
    subject,
    date,
    snippet,
  }));

  return {
    query,
    matchedCount,
    samples,
    elapsedMs: 120,
  };
}

export function summarizeDryRunPlan(matchedCount: number): BatchPlan & { formattedCount: string } {
  const plan = calculateBatchPlan(matchedCount);
  return {
    ...plan,
    formattedCount: formatCount(plan.totalMessages),
  };
}

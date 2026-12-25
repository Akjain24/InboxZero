import {
  GMAIL_CATEGORIES,
  type CategoryAgeSampleItem,
  type CategoryMeta,
  type GmailCategoryId,
} from "@/data/sampleCategoryAge";
import { calculateBatchPlan, formatCount, formatSizeMb } from "@/lib/batchPlan";

export type BulkCleanActionId = "MARK_READ" | "ARCHIVE" | "TRASH";
export type CategoryAgeMode = "category" | "age";

export type CleanTarget =
  | { kind: "category"; category: GmailCategoryId }
  | { kind: "age"; olderThanDays: number };

export interface BulkCleanActionMeta {
  id: BulkCleanActionId;
  shortLabel: string;
  label: string;
  queryQualifier: string;
  addLabelIds: string[];
  removeLabelIds: string[];
  destructive: boolean;
}

export const AGE_PRESETS = [30, 90, 180, 365] as const;
export const MAX_AGE_DAYS = 3650;

/** Action rules mirrored from Java CategoryCleanAction and AgeCleanAction. */
export const BULK_CLEAN_ACTIONS: BulkCleanActionMeta[] = [
  {
    id: "MARK_READ",
    shortLabel: "Mark Read",
    label: "Mark as read",
    queryQualifier: "is:unread",
    addLabelIds: [],
    removeLabelIds: ["UNREAD"],
    destructive: false,
  },
  {
    id: "ARCHIVE",
    shortLabel: "Archive",
    label: "Archive",
    queryQualifier: "in:inbox",
    addLabelIds: [],
    removeLabelIds: ["INBOX"],
    destructive: false,
  },
  {
    id: "TRASH",
    shortLabel: "Move to Trash",
    label: "Move to Trash",
    queryQualifier: "",
    addLabelIds: ["TRASH"],
    removeLabelIds: ["INBOX"],
    destructive: true,
  },
];

export { calculateBatchPlan, formatCount, formatSizeMb };

export function getBulkActionMeta(actionId: BulkCleanActionId): BulkCleanActionMeta {
  return BULK_CLEAN_ACTIONS.find((a) => a.id === actionId) ?? BULK_CLEAN_ACTIONS[0];
}

export function getCategoryMeta(categoryId: GmailCategoryId): CategoryMeta {
  return GMAIL_CATEGORIES.find((c) => c.id === categoryId) ?? GMAIL_CATEGORIES[0];
}

export type ParsedDaysResult =
  | { ok: true; days: number }
  | { ok: false; error: string };

/** Validates user-entered age threshold matching Java AgeFilterService (olderThanDays > 0). */
export function parseAgeDays(raw: string): ParsedDaysResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Enter days (1–3,650)." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Whole numbers only (e.g. 30, 90, 365)." };
  }
  const days = Number(trimmed);
  if (!Number.isSafeInteger(days) || days <= 0) {
    return { ok: false, error: "Must be at least 1 day." };
  }
  if (days > MAX_AGE_DAYS) {
    return { ok: false, error: `Max ${formatCount(MAX_AGE_DAYS)} days.` };
  }
  return { ok: true, days };
}

/** Builds a Gmail query matching Java CategoryCleanAction / AgeCleanAction plus optional starred guard. */
export function buildBulkCleanQuery(options: {
  target: CleanTarget;
  action: BulkCleanActionId;
  excludeStarred: boolean;
}): string {
  const actionMeta = getBulkActionMeta(options.action);
  const baseClause =
    options.target.kind === "category"
      ? getCategoryMeta(options.target.category).query
      : `older_than:${Math.max(1, Math.floor(options.target.olderThanDays))}d`;

  const parts = [baseClause];
  if (actionMeta.queryQualifier.length > 0) {
    parts.push(actionMeta.queryQualifier);
  }
  if (options.excludeStarred) {
    parts.push("-is:starred");
  }
  return parts.join(" ");
}

export function matchesBulkTarget(
  item: CategoryAgeSampleItem,
  target: CleanTarget,
  action: BulkCleanActionId,
  excludeStarred: boolean
): boolean {
  if (item.trashed) return false;
  if (target.kind === "category") {
    if (item.category !== target.category) return false;
  } else {
    if (item.ageDays <= target.olderThanDays) return false;
  }
  if (excludeStarred && item.starred) return false;
  if (action === "MARK_READ") return item.unread;
  if (action === "ARCHIVE") return item.inInbox;
  return true;
}

export interface CategorySummary {
  category: CategoryMeta;
  matchingCount: number;
  sizeMb: number;
}

export function summarizeCategories(
  items: CategoryAgeSampleItem[],
  action: BulkCleanActionId,
  excludeStarred: boolean
): CategorySummary[] {
  return GMAIL_CATEGORIES.map((category) => {
    const matching = items.filter((item) =>
      matchesBulkTarget(item, { kind: "category", category: category.id }, action, excludeStarred)
    );
    const matchingCount = matching.reduce((sum, item) => sum + item.mailboxCount, 0);
    const sizeMb = Number(
      matching.reduce((sum, item) => sum + (item.sizeKb * item.mailboxCount) / 1024, 0).toFixed(1)
    );
    return { category, matchingCount, sizeMb };
  });
}

export interface AgePresetSummary {
  days: number;
  matchingCount: number;
  sizeMb: number;
}

export function summarizeAgePresets(
  items: CategoryAgeSampleItem[],
  action: BulkCleanActionId,
  excludeStarred: boolean
): AgePresetSummary[] {
  return AGE_PRESETS.map((days) => {
    const matching = items.filter((item) =>
      matchesBulkTarget(item, { kind: "age", olderThanDays: days }, action, excludeStarred)
    );
    const matchingCount = matching.reduce((sum, item) => sum + item.mailboxCount, 0);
    const sizeMb = Number(
      matching.reduce((sum, item) => sum + (item.sizeKb * item.mailboxCount) / 1024, 0).toFixed(1)
    );
    return { days, matchingCount, sizeMb };
  });
}

export interface SelectionSummary {
  matchingItems: CategoryAgeSampleItem[];
  totalCount: number;
  totalSizeMb: number;
  starredProtectedCount: number;
}

export function summarizeSelection(
  items: CategoryAgeSampleItem[],
  target: CleanTarget,
  action: BulkCleanActionId,
  excludeStarred: boolean
): SelectionSummary {
  const matchingItems = items.filter((item) =>
    matchesBulkTarget(item, target, action, excludeStarred)
  );
  const totalCount = matchingItems.reduce((sum, item) => sum + item.mailboxCount, 0);
  const totalSizeMb = Number(
    matchingItems
      .reduce((sum, item) => sum + (item.sizeKb * item.mailboxCount) / 1024, 0)
      .toFixed(1)
  );

  const starredProtectedCount = excludeStarred
    ? items
        .filter(
          (item) =>
            item.starred && matchesBulkTarget(item, target, action, false)
        )
        .reduce((sum, item) => sum + item.mailboxCount, 0)
    : 0;

  return { matchingItems, totalCount, totalSizeMb, starredProtectedCount };
}

export function applyBulkCleanToSample(
  items: CategoryAgeSampleItem[],
  target: CleanTarget,
  action: BulkCleanActionId,
  excludeStarred: boolean
): {
  updated: CategoryAgeSampleItem[];
  affectedCount: number;
  affectedSizeMb: number;
} {
  let affectedCount = 0;
  let affectedSizeKb = 0;

  const updated = items.map((item) => {
    if (!matchesBulkTarget(item, target, action, excludeStarred)) {
      return item;
    }
    affectedCount += item.mailboxCount;
    affectedSizeKb += item.sizeKb * item.mailboxCount;

    if (action === "MARK_READ") {
      return { ...item, unread: false };
    }
    if (action === "ARCHIVE") {
      return { ...item, inInbox: false };
    }
    return { ...item, trashed: true, inInbox: false };
  });

  return {
    updated,
    affectedCount,
    affectedSizeMb: Number((affectedSizeKb / 1024).toFixed(1)),
  };
}

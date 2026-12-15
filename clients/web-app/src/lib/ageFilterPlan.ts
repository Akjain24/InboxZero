import type { AgeSampleEmail } from "@/data/sampleAgeEmails";
import type { CategoryCleanActionId } from "@/data/sampleCategories";
import {
  calculateBatchPlan,
  formatCount,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
} from "@/lib/batchPlan";
import {
  CATEGORY_ACTIONS,
  formatSizeMb,
  getActionMeta,
  type CategoryActionMeta,
} from "@/lib/categoryPlan";

export type AgeCleanActionId = CategoryCleanActionId;
export type AgeActionMeta = CategoryActionMeta;

export const AGE_ACTIONS = CATEGORY_ACTIONS;
export const AGE_PRESETS = [30, 90, 180, 365] as const;
export const MAX_AGE_DAYS = 3650;

export {
  calculateBatchPlan,
  formatCount,
  formatSizeMb,
  getActionMeta,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
};

export type ParsedDaysResult =
  | { ok: true; days: number }
  | { ok: false; error: string };

/** Validates user-entered age threshold matching Java AgeFilterService (olderThanDays > 0). */
export function parseOlderThanDays(raw: string): ParsedDaysResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Enter a positive number of days." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Use whole numbers only (for example: 30, 90, 365)." };
  }
  const days = Number(trimmed);
  if (!Number.isSafeInteger(days) || days <= 0) {
    return { ok: false, error: "Threshold must be at least 1 day." };
  }
  if (days > MAX_AGE_DAYS) {
    return { ok: false, error: `Threshold cannot exceed ${formatCount(MAX_AGE_DAYS)} days.` };
  }
  return { ok: true, days };
}

/** Builds a Gmail search query matching Java AgeCleanAction.buildQuery + optional starred guard. */
export function buildAgeFilterQuery(options: {
  olderThanDays: number;
  action: AgeCleanActionId;
  excludeStarred: boolean;
}): string {
  const safeDays = Math.max(1, Math.floor(options.olderThanDays));
  const actionMeta = getActionMeta(options.action);
  const parts = [`older_than:${safeDays}d`];

  if (actionMeta.queryQualifier.length > 0) {
    parts.push(actionMeta.queryQualifier);
  }
  if (options.excludeStarred) {
    parts.push("-is:starred");
  }

  return parts.join(" ");
}

export function matchesAgeFilterAction(
  email: AgeSampleEmail,
  olderThanDays: number,
  action: AgeCleanActionId,
  excludeStarred: boolean
): boolean {
  if (email.trashed || email.ageDays <= olderThanDays) return false;
  if (excludeStarred && email.starred) return false;
  if (action === "MARK_READ") return email.unread;
  if (action === "ARCHIVE") return email.inInbox;
  return true;
}

export interface AgePresetSummary {
  days: number;
  matchingCount: number;
  sizeMb: number;
}

export function summarizeAgeBuckets(
  emails: AgeSampleEmail[],
  action: AgeCleanActionId,
  excludeStarred: boolean
): AgePresetSummary[] {
  return AGE_PRESETS.map((days) => {
    const matching = emails.filter((e) =>
      matchesAgeFilterAction(e, days, action, excludeStarred)
    );
    const matchingCount = matching.reduce((sum, e) => sum + e.mailboxCount, 0);
    const sizeMb = Number(
      matching.reduce((sum, e) => sum + (e.sizeKb * e.mailboxCount) / 1024, 0).toFixed(1)
    );
    return { days, matchingCount, sizeMb };
  });
}

export function applyAgeActionToSample(
  emails: AgeSampleEmail[],
  olderThanDays: number,
  action: AgeCleanActionId,
  excludeStarred: boolean
): {
  updated: AgeSampleEmail[];
  affectedSampleCount: number;
  affectedMailboxCount: number;
  affectedSizeMb: number;
} {
  let affectedSampleCount = 0;
  let affectedMailboxCount = 0;
  let affectedSizeKb = 0;

  const updated = emails.map((email) => {
    if (!matchesAgeFilterAction(email, olderThanDays, action, excludeStarred)) {
      return email;
    }
    affectedSampleCount += 1;
    affectedMailboxCount += email.mailboxCount;
    affectedSizeKb += email.sizeKb * email.mailboxCount;

    if (action === "MARK_READ") {
      return { ...email, unread: false };
    }
    if (action === "ARCHIVE") {
      return { ...email, inInbox: false };
    }
    return { ...email, trashed: true, inInbox: false };
  });

  return {
    updated,
    affectedSampleCount,
    affectedMailboxCount,
    affectedSizeMb: Number((affectedSizeKb / 1024).toFixed(1)),
  };
}

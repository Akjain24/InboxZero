import {
  GMAIL_CATEGORIES,
  type CategoryCleanActionId,
  type CategoryMeta,
  type CategorySampleEmail,
  type GmailCategoryId,
} from "@/data/sampleCategories";

/**
 * Constants and action rules mirrored from
 * com.gmailcleaner.features.category.{GmailCategory, CategoryCleanAction, CategoryCleanerService}
 * and com.gmailcleaner.shared.BatchExecutionService.
 */
export const MAX_BATCH_SIZE = 1000;
export const MAX_PAGE_SIZE = 500;
export const PAUSE_BETWEEN_BATCHES_MS = 300;
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export interface CategoryActionMeta {
  id: CategoryCleanActionId;
  label: string;
  shortLabel: string;
  queryQualifier: string;
  addLabelIds: string[];
  removeLabelIds: string[];
  description: string;
  destructive: boolean;
}

export const CATEGORY_ACTIONS: CategoryActionMeta[] = [
  {
    id: "MARK_READ",
    label: "Mark as read",
    shortLabel: "Mark Read",
    queryQualifier: "is:unread",
    addLabelIds: [],
    removeLabelIds: ["UNREAD"],
    description: "Clears the UNREAD label from matching category emails without archiving or deleting.",
    destructive: false,
  },
  {
    id: "ARCHIVE",
    label: "Archive (remove from Inbox)",
    shortLabel: "Archive",
    queryQualifier: "in:inbox",
    addLabelIds: [],
    removeLabelIds: ["INBOX"],
    description: "Removes the INBOX label so emails stay searchable under All Mail.",
    destructive: false,
  },
  {
    id: "TRASH",
    label: "Move to Trash",
    shortLabel: "Move to Trash",
    queryQualifier: "",
    addLabelIds: ["TRASH"],
    removeLabelIds: ["INBOX"],
    description: "Applies the TRASH label (30-day Gmail recovery window before permanent purge).",
    destructive: true,
  },
];

export interface CategoryBatchPlan {
  totalMessages: number;
  totalBatches: number;
  listPages: number;
  estimatedSeconds: number;
}

export interface CategoryCounts {
  category: CategoryMeta;
  totalCount: number;
  unreadCount: number;
  inboxCount: number;
  sizeMb: number;
  matchingCount: number;
}

export function getActionMeta(actionId: CategoryCleanActionId): CategoryActionMeta {
  return CATEGORY_ACTIONS.find((a) => a.id === actionId) ?? CATEGORY_ACTIONS[0];
}

export function getCategoryMeta(categoryId: GmailCategoryId): CategoryMeta {
  return GMAIL_CATEGORIES.find((c) => c.id === categoryId) ?? GMAIL_CATEGORIES[0];
}

/** Builds a Gmail search query matching Java CategoryCleanAction.buildQuery + optional starred guard. */
export function buildCategoryQuery(options: {
  category: GmailCategoryId;
  action: CategoryCleanActionId;
  excludeStarred: boolean;
}): string {
  const categoryMeta = getCategoryMeta(options.category);
  const actionMeta = getActionMeta(options.action);
  const parts = [categoryMeta.query];

  if (actionMeta.queryQualifier.length > 0) {
    parts.push(actionMeta.queryQualifier);
  }
  if (options.excludeStarred) {
    parts.push("-is:starred");
  }

  return parts.join(" ");
}

export function calculateCategoryBatchPlan(messageCount: number): CategoryBatchPlan {
  const safe = Number.isFinite(messageCount) ? Math.max(0, Math.floor(messageCount)) : 0;
  if (safe === 0) {
    return { totalMessages: 0, totalBatches: 0, listPages: 0, estimatedSeconds: 0 };
  }
  const totalBatches = Math.ceil(safe / MAX_BATCH_SIZE);
  const listPages = Math.ceil(safe / MAX_PAGE_SIZE);
  const pauseSec = ((totalBatches - 1) * PAUSE_BETWEEN_BATCHES_MS) / 1000;
  const reqSec = listPages * 0.15 + totalBatches * 0.25;
  return {
    totalMessages: safe,
    totalBatches,
    listPages,
    estimatedSeconds: Number((pauseSec + reqSec).toFixed(1)),
  };
}

export function matchesCategoryAction(
  email: CategorySampleEmail,
  category: GmailCategoryId,
  action: CategoryCleanActionId,
  excludeStarred: boolean
): boolean {
  if (email.trashed || email.category !== category) return false;
  if (excludeStarred && email.starred) return false;
  if (action === "MARK_READ") return email.unread;
  if (action === "ARCHIVE") return email.inInbox;
  return true;
}

export function applyCategoryActionToSample(
  emails: CategorySampleEmail[],
  category: GmailCategoryId,
  action: CategoryCleanActionId,
  excludeStarred: boolean
): { updated: CategorySampleEmail[]; affectedCount: number } {
  let affectedCount = 0;
  const updated = emails.map((email) => {
    if (!matchesCategoryAction(email, category, action, excludeStarred)) {
      return email;
    }
    affectedCount += 1;
    if (action === "MARK_READ") {
      return { ...email, unread: false };
    }
    if (action === "ARCHIVE") {
      return { ...email, inInbox: false };
    }
    return { ...email, trashed: true, inInbox: false };
  });

  return { updated, affectedCount };
}

/**
 * Computes realistic preview counts by scaling baseline mailbox counts down
 * proportionally as sample header items in that category are cleaned.
 */
export function summarizeCategoryCounts(
  emails: CategorySampleEmail[],
  initialEmails: CategorySampleEmail[],
  action: CategoryCleanActionId,
  excludeStarred: boolean
): CategoryCounts[] {
  return GMAIL_CATEGORIES.map((cat) => {
    const initialInCat = initialEmails.filter((e) => e.category === cat.id);
    const currentInCat = emails.filter((e) => e.category === cat.id && !e.trashed);

    const initTotal = Math.max(1, initialInCat.length);
    const initUnread = Math.max(1, initialInCat.filter((e) => e.unread).length);
    const initInbox = Math.max(1, initialInCat.filter((e) => e.inInbox).length);

    const curUnread = currentInCat.filter((e) => e.unread).length;
    const curInbox = currentInCat.filter((e) => e.inInbox).length;

    const totalCount = Math.round((currentInCat.length / initTotal) * cat.baselineTotalCount);
    const unreadCount = Math.round((curUnread / initUnread) * cat.baselineUnreadCount);
    const inboxCount = Math.round((curInbox / initInbox) * cat.baselineInboxCount);
    const sizeMb = Number(((currentInCat.length / initTotal) * cat.baselineSizeMb).toFixed(1));

    const matchingSamples = emails.filter((e) =>
      matchesCategoryAction(e, cat.id, action, excludeStarred)
    );
    const starredPenalty = excludeStarred
      ? currentInCat.filter((e) => e.starred && matchesCategoryAction(e, cat.id, action, false)).length
      : 0;

    let matchingCount = 0;
    if (matchingSamples.length > 0) {
      if (action === "MARK_READ") {
        matchingCount = Math.max(
          matchingSamples.length,
          unreadCount - starredPenalty * 120
        );
      } else if (action === "ARCHIVE") {
        matchingCount = Math.max(
          matchingSamples.length,
          inboxCount - starredPenalty * 140
        );
      } else {
        matchingCount = Math.max(
          matchingSamples.length,
          totalCount - starredPenalty * 180
        );
      }
    }

    return {
      category: cat,
      totalCount,
      unreadCount,
      inboxCount,
      sizeMb,
      matchingCount,
    };
  });
}

export function formatCount(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return new Intl.NumberFormat("en-US").format(safe);
}

export function formatSizeMb(sizeMb: number): string {
  const safe = Number.isFinite(sizeMb) ? Math.max(0, sizeMb) : 0;
  if (safe >= 1024) {
    return `${(safe / 1024).toFixed(2)} GB`;
  }
  return `${safe.toFixed(1)} MB`;
}

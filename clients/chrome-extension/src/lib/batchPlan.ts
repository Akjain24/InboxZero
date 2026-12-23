export type MailCategory = "All" | "Promotions" | "Updates" | "Social";
export type AgeFilter = "all" | "30d" | "90d" | "365d";

export interface SenderCluster {
  id: string;
  senderName: string;
  senderEmail: string;
  category: Exclude<MailCategory, "All">;
  unreadCount: number;
  oldestDaysAgo: number;
  totalSizeMb: number;
  protectedVip: boolean;
}

/**
 * Constants mirrored from com.gmailcleaner.shared.BatchExecutionService
 * and com.gmailcleaner.features.markread.MarkReadService.
 */
export const MAX_BATCH_SIZE = 1000;
export const MAX_PAGE_SIZE = 500;
export const PAUSE_BETWEEN_BATCHES_MS = 300;
export const UNREAD_QUERY = "is:unread";
export const UNREAD_LABEL = "UNREAD";
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export interface BatchPlan {
  totalMessages: number;
  totalBatches: number;
  listPages: number;
  estimatedSeconds: number;
}

/** Calculates Gmail API pagination and batchModify call counts for a dry-run preview. */
export function calculateBatchPlan(unreadCount: number): BatchPlan {
  const safeCount = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
  if (safeCount === 0) {
    return {
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    };
  }

  const totalBatches = Math.ceil(safeCount / MAX_BATCH_SIZE);
  const listPages = Math.ceil(safeCount / MAX_PAGE_SIZE);
  const pauseSeconds = ((totalBatches - 1) * PAUSE_BETWEEN_BATCHES_MS) / 1000;
  const requestSeconds = listPages * 0.15 + totalBatches * 0.25;

  return {
    totalMessages: safeCount,
    totalBatches,
    listPages,
    estimatedSeconds: Number((pauseSeconds + requestSeconds).toFixed(1)),
  };
}

/** Builds a transparent Gmail search query string from active popup filters. */
export function buildGmailQuery(options: {
  category: MailCategory;
  age: AgeFilter;
  protectStarred: boolean;
  senderEmail?: string;
  exclusions?: string[];
}): string {
  const parts = [UNREAD_QUERY];

  if (options.category !== "All") {
    parts.push(`category:${options.category.toLowerCase()}`);
  }
  if (options.age !== "all") {
    parts.push(`older_than:${options.age}`);
  }
  if (options.protectStarred) {
    parts.push("-is:starred");
  }
  if (options.senderEmail && options.senderEmail.trim().length > 0) {
    parts.push(`from:${options.senderEmail.trim()}`);
  }
  if (options.exclusions) {
    for (const token of options.exclusions) {
      const clean = token.trim();
      if (clean.length > 0 && !parts.includes(clean)) {
        parts.push(clean);
      }
    }
  }

  return parts.join(" ");
}

export function getMinDaysForAge(age: AgeFilter): number {
  switch (age) {
    case "30d":
      return 30;
    case "90d":
      return 90;
    case "365d":
      return 365;
    default:
      return 0;
  }
}

export function filterClusters(
  clusters: SenderCluster[],
  category: MailCategory,
  age: AgeFilter
): SenderCluster[] {
  const minDays = getMinDaysForAge(age);
  return clusters.filter((cluster) => {
    if (cluster.unreadCount <= 0) return false;
    if (category !== "All" && cluster.category !== category) return false;
    if (minDays > 0 && cluster.oldestDaysAgo < minDays) return false;
    return true;
  });
}

export function formatCount(value: number): string {
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return new Intl.NumberFormat("en-US").format(safeValue);
}

export function formatSizeMb(sizeMb: number): string {
  const safe = Number.isFinite(sizeMb) ? Math.max(0, sizeMb) : 0;
  if (safe >= 1000) {
    return `${(safe / 1024).toFixed(1)} GB`;
  }
  return `${safe.toFixed(1)} MB`;
}

import type { AgeFilter, MailCategory } from "@/data/sampleInbox";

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
  const safeCount = Math.max(0, Math.floor(unreadCount));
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
  const estimatedSeconds = Number((pauseSeconds + requestSeconds).toFixed(1));

  return {
    totalMessages: safeCount,
    totalBatches,
    listPages,
    estimatedSeconds,
  };
}

/** Returns how many message IDs are updated in a 1-based batch index. */
export function getBatchSize(batchNumber: number, totalMessages: number): number {
  if (batchNumber < 1 || totalMessages <= 0) return 0;
  const start = (batchNumber - 1) * MAX_BATCH_SIZE;
  if (start >= totalMessages) return 0;
  return Math.min(MAX_BATCH_SIZE, totalMessages - start);
}

/** Builds a transparent Gmail search query string from active UI filters. */
export function buildGmailQuery(options: {
  category: MailCategory | "All";
  age: AgeFilter;
  search: string;
  excludeProtected: boolean;
}): string {
  const parts = [UNREAD_QUERY];

  if (options.category !== "All") {
    parts.push(`category:${options.category.toLowerCase()}`);
  }
  if (options.age !== "all") {
    parts.push(`older_than:${options.age}`);
  }
  if (options.excludeProtected) {
    parts.push("-is:starred");
  }
  const trimmed = options.search.trim();
  if (trimmed.length > 0) {
    parts.push(trimmed.includes(" ") ? `"${trimmed}"` : trimmed);
  }

  return parts.join(" ");
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.max(0, Math.floor(value)));
}

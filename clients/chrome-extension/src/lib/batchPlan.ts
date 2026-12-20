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

export type PopupMode = "unread" | "trash-spam" | "attachments";
export type TrashSpamBucket = "all" | "trash" | "spam";
export type AttachmentThreshold = "5M" | "10M" | "25M";
export type AttachmentAction = "ARCHIVE" | "TRASH";

export interface TrashSpamCluster {
  id: string;
  label: string;
  bucket: "trash" | "spam";
  messageCount: number;
  totalSizeMb: number;
  oldestDaysAgo: number;
}

export interface AttachmentItem {
  id: string;
  senderName: string;
  subject: string;
  filename: string;
  sizeMb: number;
  ageDays: number;
  starred: boolean;
  protectedKeep: boolean;
}

export const ATTACHMENT_MIN_MB: Record<AttachmentThreshold, number> = {
  "5M": 5,
  "10M": 10,
  "25M": 25,
};

export const ATTACHMENT_ACTION_CONFIG: Record<
  AttachmentAction,
  { label: string; addLabelIds: string[]; removeLabelIds: string[] }
> = {
  ARCHIVE: {
    label: "Archive",
    addLabelIds: [],
    removeLabelIds: ["INBOX"],
  },
  TRASH: {
    label: "Move to Trash",
    addLabelIds: ["TRASH"],
    removeLabelIds: ["INBOX"],
  },
};

/** Mirrors TrashSpamScope queries in com.gmailcleaner.features.trashspam.TrashSpamScope. */
export function buildTrashSpamQuery(bucket: TrashSpamBucket): string {
  if (bucket === "trash") return "in:trash";
  if (bucket === "spam") return "in:spam";
  return "in:trash OR in:spam";
}

/** Mirrors AttachmentFinderService.buildQuery (`larger:XM`) with optional starred exclusion. */
export function buildAttachmentQuery(options: {
  threshold: AttachmentThreshold;
  protectStarred: boolean;
}): string {
  const parts = [`larger:${options.threshold}`];
  if (options.protectStarred) {
    parts.push("-is:starred");
  }
  return parts.join(" ");
}

export function filterTrashSpamClusters(
  clusters: TrashSpamCluster[],
  bucket: TrashSpamBucket
): TrashSpamCluster[] {
  return clusters.filter((c) => {
    if (c.messageCount <= 0) return false;
    if (bucket !== "all" && c.bucket !== bucket) return false;
    return true;
  });
}

export function filterAttachmentItems(
  items: AttachmentItem[],
  threshold: AttachmentThreshold,
  protectStarred: boolean
): AttachmentItem[] {
  const minMb = ATTACHMENT_MIN_MB[threshold];
  return items.filter((item) => {
    if (item.sizeMb < minMb) return false;
    if (protectStarred && item.starred) return false;
    return true;
  });
}

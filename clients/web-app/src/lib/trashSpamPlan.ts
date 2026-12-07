export type TrashSpamBucket = "trash" | "spam";
export type BucketFilter = "all" | TrashSpamBucket;
export type TrashSpamAgeFilter = "all" | "7d" | "30d";

export interface TrashSpamCluster {
  id: string;
  bucket: TrashSpamBucket;
  senderName: string;
  senderEmail: string;
  sampleSubject: string;
  sampleDate: string;
  snippet: string;
  messageCount: number;
  totalSizeMb: number;
  oldestDaysInFolder: number;
  hasAttachment: boolean;
  likelyImportant: boolean;
  kept: boolean;
}

export interface BatchPlan {
  totalMessages: number;
  totalBatches: number;
  listPages: number;
  estimatedSeconds: number;
}

export interface StorageImpact {
  trashCount: number;
  trashSizeMb: number;
  spamCount: number;
  spamSizeMb: number;
  keptCount: number;
  selectedCount: number;
  selectedSizeMb: number;
  freedGb: number;
  projectedUsedGb: number;
  usagePercentBefore: number;
  usagePercentAfter: number;
  trashPercentOfQuota: number;
  spamPercentOfQuota: number;
  batchPlan: BatchPlan;
}

export const MAX_BATCH_SIZE = 1000;
export const MAX_PAGE_SIZE = 500;
export const PAUSE_BETWEEN_BATCHES_MS = 300;
export const GMAIL_AUTO_PURGE_DAYS = 30;
export const DEFAULT_QUOTA_GB = 15.0;
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export function calculateBatchPlan(messageCount: number): BatchPlan {
  const safeCount = Number.isFinite(messageCount) ? Math.max(0, Math.floor(messageCount)) : 0;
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

export function buildTrashSpamQuery(options: {
  bucket: BucketFilter;
  age: TrashSpamAgeFilter;
  search?: string;
}): string {
  const parts: string[] = [];

  if (options.bucket === "trash") {
    parts.push("in:trash");
  } else if (options.bucket === "spam") {
    parts.push("in:spam");
  } else {
    parts.push("(in:trash OR in:spam)");
  }

  if (options.age !== "all") {
    parts.push(`older_than:${options.age}`);
  }

  const trimmed = options.search?.trim() ?? "";
  if (trimmed.length > 0) {
    parts.push(trimmed.includes(" ") ? `"${trimmed}"` : trimmed);
  }

  return parts.join(" ");
}

export function filterTrashSpamItems(
  items: TrashSpamCluster[],
  bucket: BucketFilter,
  age: TrashSpamAgeFilter,
  search: string
): TrashSpamCluster[] {
  const minDays = age === "7d" ? 7 : age === "30d" ? 30 : 0;
  const query = search.trim().toLowerCase();

  return items.filter((item) => {
    if (item.messageCount <= 0) return false;
    if (bucket !== "all" && item.bucket !== bucket) return false;
    if (minDays > 0 && item.oldestDaysInFolder < minDays) return false;
    if (query.length > 0) {
      const hay = `${item.senderName} ${item.senderEmail} ${item.sampleSubject}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function calculateStorageImpact(options: {
  items: TrashSpamCluster[];
  selectedIds: Set<string>;
  currentUsedGb: number;
  quotaGb?: number;
}): StorageImpact {
  const quotaGb = Math.max(0.1, options.quotaGb ?? DEFAULT_QUOTA_GB);
  const currentUsedGb = Math.max(0, Math.min(quotaGb, options.currentUsedGb));

  let trashCount = 0;
  let trashSizeMb = 0;
  let spamCount = 0;
  let spamSizeMb = 0;
  let keptCount = 0;
  let selectedCount = 0;
  let selectedSizeMb = 0;

  for (const item of options.items) {
    if (item.messageCount <= 0) continue;

    if (item.bucket === "trash") {
      trashCount += item.messageCount;
      trashSizeMb += item.totalSizeMb;
    } else {
      spamCount += item.messageCount;
      spamSizeMb += item.totalSizeMb;
    }

    if (item.kept) {
      keptCount += item.messageCount;
      continue;
    }

    if (options.selectedIds.has(item.id)) {
      selectedCount += item.messageCount;
      selectedSizeMb += item.totalSizeMb;
    }
  }

  const freedGb = selectedSizeMb / 1024;
  const projectedUsedGb = Math.max(0, currentUsedGb - freedGb);
  const clampPct = (val: number) => Math.min(100, Math.max(0, Number(val.toFixed(1))));

  return {
    trashCount,
    trashSizeMb,
    spamCount,
    spamSizeMb,
    keptCount,
    selectedCount,
    selectedSizeMb,
    freedGb,
    projectedUsedGb,
    usagePercentBefore: clampPct((currentUsedGb / quotaGb) * 100),
    usagePercentAfter: clampPct((projectedUsedGb / quotaGb) * 100),
    trashPercentOfQuota: clampPct((trashSizeMb / 1024 / quotaGb) * 100),
    spamPercentOfQuota: clampPct((spamSizeMb / 1024 / quotaGb) * 100),
    batchPlan: calculateBatchPlan(selectedCount),
  };
}

export function daysUntilAutoPurge(daysInFolder: number): number {
  const safeDays = Number.isFinite(daysInFolder) ? Math.max(0, Math.floor(daysInFolder)) : 0;
  return Math.max(0, GMAIL_AUTO_PURGE_DAYS - safeDays);
}

export function formatCount(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return new Intl.NumberFormat("en-US").format(safe);
}

export function formatStorageMb(sizeMb: number): string {
  const safe = Number.isFinite(sizeMb) ? Math.max(0, sizeMb) : 0;
  if (safe >= 1024) {
    return `${(safe / 1024).toFixed(2)} GB`;
  }
  return `${safe.toFixed(1)} MB`;
}

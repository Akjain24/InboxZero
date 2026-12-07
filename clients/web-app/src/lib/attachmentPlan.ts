export type SizeThreshold = "5M" | "10M" | "25M";
export type AttachmentKind = "All" | "PDF" | "Video" | "Archive" | "Deck";

export interface HeavyAttachmentEmail {
  id: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  date: string;
  attachmentName: string;
  attachmentKind: Exclude<AttachmentKind, "All">;
  sizeMb: number;
  ageDays: number;
  starred: boolean;
  protectedKeep: boolean;
  trashed: boolean;
}

export interface AttachmentBatchPlan {
  totalMessages: number;
  totalBatches: number;
  estimatedSeconds: number;
}

export interface AttachmentSummary {
  activeCount: number;
  totalAvailableMb: number;
  protectedCount: number;
  selectedCount: number;
  selectedSizeMb: number;
  batchPlan: AttachmentBatchPlan;
}

export const MAX_BATCH_SIZE = 1000;
export const MAX_PAGE_SIZE = 500;
export const PAUSE_BETWEEN_BATCHES_MS = 300;
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

const THRESHOLD_MIN_MB: Record<SizeThreshold, number> = {
  "5M": 5,
  "10M": 10,
  "25M": 25,
};

const KIND_FILENAME_FILTER: Record<Exclude<AttachmentKind, "All">, string> = {
  PDF: "filename:pdf",
  Video: "(filename:mp4 OR filename:mov)",
  Archive: "(filename:zip OR filename:tar.gz)",
  Deck: "(filename:pptx OR filename:key)",
};

export function calculateAttachmentBatchPlan(messageCount: number): AttachmentBatchPlan {
  const safe = Number.isFinite(messageCount) ? Math.max(0, Math.floor(messageCount)) : 0;
  if (safe === 0) {
    return { totalMessages: 0, totalBatches: 0, estimatedSeconds: 0 };
  }
  const totalBatches = Math.ceil(safe / MAX_BATCH_SIZE);
  const listPages = Math.ceil(safe / MAX_PAGE_SIZE);
  const pauseSec = ((totalBatches - 1) * PAUSE_BETWEEN_BATCHES_MS) / 1000;
  const reqSec = listPages * 0.15 + totalBatches * 0.25;
  return {
    totalMessages: safe,
    totalBatches,
    estimatedSeconds: Number((pauseSec + reqSec).toFixed(1)),
  };
}

export function buildAttachmentQuery(options: {
  threshold: SizeThreshold;
  kind: AttachmentKind;
  excludeStarred: boolean;
  search?: string;
}): string {
  const parts = ["has:attachment", `larger:${options.threshold}`];

  if (options.excludeStarred) {
    parts.push("-is:starred");
  }
  if (options.kind !== "All") {
    parts.push(KIND_FILENAME_FILTER[options.kind]);
  }
  const trimmed = options.search?.trim() ?? "";
  if (trimmed.length > 0) {
    parts.push(trimmed.includes(" ") ? `"${trimmed}"` : trimmed);
  }

  return parts.join(" ");
}

export function filterAttachmentEmails(
  items: HeavyAttachmentEmail[],
  threshold: SizeThreshold,
  kind: AttachmentKind,
  excludeStarred: boolean,
  search: string
): HeavyAttachmentEmail[] {
  const minMb = THRESHOLD_MIN_MB[threshold];
  const q = search.trim().toLowerCase();

  return items
    .filter((item) => {
      if (item.trashed) return false;
      if (item.sizeMb < minMb) return false;
      if (excludeStarred && item.starred) return false;
      if (kind !== "All" && item.attachmentKind !== kind) return false;
      if (q.length > 0) {
        const hay =
          `${item.senderName} ${item.senderEmail} ${item.subject} ${item.attachmentName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.sizeMb - a.sizeMb);
}

export function summarizeAttachmentSelection(
  items: HeavyAttachmentEmail[],
  selectedIds: Set<string>
): AttachmentSummary {
  let activeCount = 0;
  let totalAvailableMb = 0;
  let protectedCount = 0;
  let selectedCount = 0;
  let selectedSizeMb = 0;

  for (const item of items) {
    if (item.trashed) continue;
    activeCount += 1;
    totalAvailableMb += item.sizeMb;

    if (item.protectedKeep) {
      protectedCount += 1;
      continue;
    }

    if (selectedIds.has(item.id)) {
      selectedCount += 1;
      selectedSizeMb += item.sizeMb;
    }
  }

  return {
    activeCount,
    totalAvailableMb,
    protectedCount,
    selectedCount,
    selectedSizeMb,
    batchPlan: calculateAttachmentBatchPlan(selectedCount),
  };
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

export type SenderCleanAction = "MARK_READ" | "ARCHIVE" | "TRASH";
export type ScanScope = "is:unread" | "in:inbox" | "all";
export type SenderCategory = "Promotions" | "Updates" | "Social" | "Primary";

export interface SenderLeaderboardEntry {
  id: string;
  email: string;
  displayName: string;
  category: SenderCategory;
  totalCount: number;
  unreadCount: number;
  inboxCount: number;
  totalSizeMb: number;
  protectedVip: boolean;
  sampleSubject: string;
  latestDate: string;
}

export interface RankedSender extends SenderLeaderboardEntry {
  rank: number;
  activeCount: number;
  sharePercent: number;
}

export interface SenderBatchPlan {
  totalMessages: number;
  totalBatches: number;
  estimatedSeconds: number;
}

export interface TopSendersSelectionSummary {
  selectedSendersCount: number;
  affectedMessages: number;
  affectedSizeMb: number;
  protectedCount: number;
  batchPlan: SenderBatchPlan;
}

export const MAX_BATCH_SIZE = 1000;
export const MAX_PAGE_SIZE = 500;
export const PAUSE_BETWEEN_BATCHES_MS = 300;
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export const ACTION_META: Record<
  SenderCleanAction,
  { label: string; shortLabel: string; qualifier: string; addLabels: string[]; removeLabels: string[] }
> = {
  MARK_READ: {
    label: "Mark as read",
    shortLabel: "Mark Read",
    qualifier: "is:unread",
    addLabels: [],
    removeLabels: ["UNREAD"],
  },
  ARCHIVE: {
    label: "Archive (remove from Inbox)",
    shortLabel: "Archive",
    qualifier: "in:inbox",
    addLabels: [],
    removeLabels: ["INBOX"],
  },
  TRASH: {
    label: "Move to Trash",
    shortLabel: "Move to Trash",
    qualifier: "",
    addLabels: ["TRASH"],
    removeLabels: ["INBOX"],
  },
};

export function getCountForScope(entry: SenderLeaderboardEntry, scope: ScanScope): number {
  if (scope === "is:unread") return entry.unreadCount;
  if (scope === "in:inbox") return entry.inboxCount;
  return entry.totalCount;
}

export function getCountForAction(entry: SenderLeaderboardEntry, action: SenderCleanAction): number {
  if (action === "MARK_READ") return entry.unreadCount;
  if (action === "ARCHIVE") return entry.inboxCount;
  return entry.totalCount;
}

export function buildSenderActionQuery(senderEmail: string, action: SenderCleanAction): string {
  const cleanEmail = senderEmail.trim().toLowerCase();
  const fromClause = `from:${cleanEmail}`;
  const qualifier = ACTION_META[action].qualifier;
  return qualifier.length > 0 ? `${fromClause} ${qualifier}` : fromClause;
}

export function calculateBatchPlan(messageCount: number): SenderBatchPlan {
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

/**
 * Mirrors TopSendersService: ranks senders by active count descending, then email ascending,
 * computing each sender's percentage share of the scanned scope.
 */
export function rankTopSenders(
  senders: SenderLeaderboardEntry[],
  scope: ScanScope,
  search: string,
  limit = 10
): RankedSender[] {
  const q = search.trim().toLowerCase();
  const active = senders
    .map((entry) => ({
      entry,
      activeCount: getCountForScope(entry, scope),
    }))
    .filter(({ entry, activeCount }) => {
      if (activeCount <= 0) return false;
      if (q.length === 0) return true;
      const hay = `${entry.displayName} ${entry.email} ${entry.sampleSubject}`.toLowerCase();
      return hay.includes(q);
    });

  const totalInScope = active.reduce((sum, item) => sum + item.activeCount, 0);
  if (totalInScope === 0) return [];

  active.sort(
    (a, b) => b.activeCount - a.activeCount || a.entry.email.localeCompare(b.entry.email)
  );

  return active.slice(0, Math.max(1, limit)).map((item, idx) => ({
    ...item.entry,
    rank: idx + 1,
    activeCount: item.activeCount,
    sharePercent: Number(((item.activeCount * 100) / totalInScope).toFixed(1)),
  }));
}

export function summarizeSenderSelection(
  senders: SenderLeaderboardEntry[],
  selectedIds: Set<string>,
  action: SenderCleanAction
): TopSendersSelectionSummary {
  let selectedSendersCount = 0;
  let affectedMessages = 0;
  let affectedSizeMb = 0;
  let protectedCount = 0;

  for (const sender of senders) {
    if (sender.protectedVip) {
      protectedCount += 1;
      continue;
    }
    const count = getCountForAction(sender, action);
    if (count <= 0 || !selectedIds.has(sender.id)) continue;

    selectedSendersCount += 1;
    affectedMessages += count;
    const ratio = sender.totalCount > 0 ? count / sender.totalCount : 0;
    affectedSizeMb += sender.totalSizeMb * ratio;
  }

  return {
    selectedSendersCount,
    affectedMessages,
    affectedSizeMb: Number(affectedSizeMb.toFixed(1)),
    protectedCount,
    batchPlan: calculateBatchPlan(affectedMessages),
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

import {
  calculateBatchPlan,
  type BatchPlan,
} from "@/lib/batchPlan";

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
}

export interface RankedSender extends SenderLeaderboardEntry {
  rank: number;
  activeCount: number;
  sharePercent: number;
}

export interface TopSendersSelectionSummary {
  selectedSendersCount: number;
  affectedMessages: number;
  affectedSizeMb: number;
  protectedCount: number;
  batchPlan: BatchPlan;
}

export const UNKNOWN_SENDER = "(unknown)";

export const ACTION_META: Record<
  SenderCleanAction,
  {
    shortLabel: string;
    buttonVerb: string;
    qualifier: string;
    addLabels: string[];
    removeLabels: string[];
  }
> = {
  MARK_READ: {
    shortLabel: "Mark Read",
    buttonVerb: "Mark Read",
    qualifier: "is:unread",
    addLabels: [],
    removeLabels: ["UNREAD"],
  },
  ARCHIVE: {
    shortLabel: "Archive",
    buttonVerb: "Archive",
    qualifier: "in:inbox",
    addLabels: [],
    removeLabels: ["INBOX"],
  },
  TRASH: {
    shortLabel: "Trash",
    buttonVerb: "Move to Trash",
    qualifier: "",
    addLabels: ["TRASH"],
    removeLabels: ["INBOX"],
  },
};

export const SCOPE_QUERY: Record<ScanScope, string> = {
  "is:unread": "is:unread",
  "in:inbox": "in:inbox",
  all: "in:anywhere",
};

export function getCountForScope(
  entry: SenderLeaderboardEntry,
  scope: ScanScope
): number {
  if (scope === "is:unread") return entry.unreadCount;
  if (scope === "in:inbox") return entry.inboxCount;
  return entry.totalCount;
}

export function getCountForAction(
  entry: SenderLeaderboardEntry,
  action: SenderCleanAction
): number {
  if (action === "MARK_READ") return entry.unreadCount;
  if (action === "ARCHIVE") return entry.inboxCount;
  return entry.totalCount;
}

/**
 * Parses a Gmail `From` header (e.g. `"GitHub" <notifications@github.com>`)
 * into normalized lowercase email and display name, matching TopSendersService.
 */
export function parseFromHeader(rawFrom: string | null | undefined): {
  email: string;
  displayName: string;
} {
  if (!rawFrom || rawFrom.trim().length === 0) {
    return { email: UNKNOWN_SENDER, displayName: "" };
  }

  const trimmed = rawFrom.trim();
  const lt = trimmed.lastIndexOf("<");
  const gt = trimmed.lastIndexOf(">");
  if (lt >= 0 && gt > lt) {
    const email = trimmed.slice(lt + 1, gt).trim().toLowerCase();
    let name = trimmed.slice(0, lt).trim();
    if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) {
      name = name.slice(1, -1).trim();
    }
    return {
      email: email.length > 0 ? email : UNKNOWN_SENDER,
      displayName: name,
    };
  }

  return { email: trimmed.toLowerCase(), displayName: "" };
}

/**
 * Builds a Gmail search query scoped to the selected sender addresses and cleanup action.
 */
export function buildTopSendersQuery(options: {
  senderEmails: string[];
  action: SenderCleanAction;
  protectStarred: boolean;
}): string {
  const cleanEmails = Array.from(
    new Set(
      options.senderEmails
        .map((email) => email.trim().toLowerCase())
        .filter(
          (email) =>
            email.length > 0 &&
            email !== UNKNOWN_SENDER &&
            !/\s/.test(email)
        )
    )
  );

  if (cleanEmails.length === 0) {
    return "";
  }

  const fromClause =
    cleanEmails.length === 1
      ? `from:${cleanEmails[0]}`
      : `(${cleanEmails.map((email) => `from:${email}`).join(" OR ")})`;

  const parts = [fromClause];
  const qualifier = ACTION_META[options.action].qualifier;
  if (qualifier.length > 0) {
    parts.push(qualifier);
  }
  if (options.protectStarred) {
    parts.push("-is:starred");
  }

  return parts.join(" ");
}

/**
 * Ranks senders descending by active count (then ascending by email),
 * computing each sender's percentage share within the scanned scope.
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
    (a, b) =>
      b.activeCount - a.activeCount || a.entry.email.localeCompare(b.entry.email)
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

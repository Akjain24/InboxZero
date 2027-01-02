import { INITIAL_AGE_SAMPLE_EMAILS } from "@/data/sampleAgeEmails";
import { INITIAL_HEAVY_ATTACHMENTS } from "@/data/sampleAttachments";
import { GMAIL_CATEGORIES } from "@/data/sampleCategories";
import { INITIAL_CLUSTERS } from "@/data/sampleInbox";
import { INITIAL_TOP_SENDERS } from "@/data/sampleTopSenders";
import {
  ACCOUNT_QUOTA_GB,
  INITIAL_STORAGE_USED_GB,
  INITIAL_TRASH_SPAM_CLUSTERS,
} from "@/data/sampleTrashSpam";
import {
  DEFAULT_SHIELD_GUARDS,
  INITIAL_WHITELIST_RULES,
  SAMPLE_SHIELD_EMAILS,
} from "@/data/sampleWhitelist";
import { summarizeAgeBuckets } from "@/lib/ageFilterPlan";
import { calculateBatchPlan, formatCount, type BatchPlan } from "@/lib/batchPlan";
import { formatStorageMb } from "@/lib/trashSpamPlan";
import { buildExclusionQuery, summarizeShieldCoverage } from "@/lib/vipShield";

export type CleanerTabId =
  | "workbench"
  | "top-senders"
  | "categories"
  | "age-filter"
  | "trash-spam"
  | "attachments"
  | "vip-shield";

export interface CleanerBucketSummary {
  id: CleanerTabId;
  dayLabel: string;
  title: string;
  actionSummary: string;
  query: string;
  candidateCount: number;
  recoverableMb: number;
  reclaimsStorage: boolean;
  destructive: boolean;
  selectable: boolean;
}

export interface OverviewSnapshot {
  buckets: CleanerBucketSummary[];
  unreadBacklogCount: number;
  totalRecoverableMb: number;
  staleOver90dCount: number;
  activeVipRulesCount: number;
  vipProtectedUnreadCount: number;
  storageUsedGb: number;
  quotaGb: number;
}

export interface CleanupSimulation {
  selectedBucketsCount: number;
  totalMessagesAffected: number;
  freedMb: number;
  freedGb: number;
  projectedUsedGb: number;
  usagePercentBefore: number;
  usagePercentAfter: number;
  batchPlan: BatchPlan;
  combinedQueries: string[];
}

export { formatCount, formatStorageMb };

function roundOneDecimal(value: number): number {
  return Number(value.toFixed(1));
}

/**
 * Aggregates dry-run metrics across all Day 0-7 cleaner datasets without mutating state.
 */
export function buildOverviewSnapshot(): OverviewSnapshot {
  const unreadClusters = INITIAL_CLUSTERS.filter((c) => !c.protectedVip && c.unreadCount > 0);
  const unreadClusterCount = unreadClusters.reduce((sum, c) => sum + c.unreadCount, 0);

  const nonVipSenders = INITIAL_TOP_SENDERS.filter((s) => !s.protectedVip);
  const topSendersUnread = nonVipSenders.reduce((sum, s) => sum + s.unreadCount, 0);

  const categoryTotalCount = GMAIL_CATEGORIES.reduce((sum, c) => sum + c.baselineTotalCount, 0);
  const categoryTotalMb = roundOneDecimal(
    GMAIL_CATEGORIES.reduce((sum, c) => sum + c.baselineSizeMb, 0)
  );
  const categoryUnreadCount = GMAIL_CATEGORIES.reduce((sum, c) => sum + c.baselineUnreadCount, 0);

  const age90Summary = summarizeAgeBuckets(INITIAL_AGE_SAMPLE_EMAILS, "TRASH", true).find(
    (b) => b.days === 90
  );
  const staleOver90dCount = age90Summary?.matchingCount ?? 0;
  const staleOver90dMb = age90Summary?.sizeMb ?? 0;

  const trashSpamActive = INITIAL_TRASH_SPAM_CLUSTERS.filter((c) => !c.kept);
  const trashSpamCount = trashSpamActive.reduce((sum, c) => sum + c.messageCount, 0);
  const trashSpamMb = roundOneDecimal(
    trashSpamActive.reduce((sum, c) => sum + c.totalSizeMb, 0)
  );

  const heavyAttachments = INITIAL_HEAVY_ATTACHMENTS.filter(
    (a) => !a.trashed && !a.protectedKeep && !a.starred
  );
  const heavyAttachmentCount = heavyAttachments.length;
  const heavyAttachmentMb = roundOneDecimal(
    heavyAttachments.reduce((sum, a) => sum + a.sizeMb, 0)
  );

  const shieldCoverage = summarizeShieldCoverage(
    SAMPLE_SHIELD_EMAILS,
    INITIAL_WHITELIST_RULES,
    DEFAULT_SHIELD_GUARDS
  );
  const exclusionQuery = buildExclusionQuery(INITIAL_WHITELIST_RULES, DEFAULT_SHIELD_GUARDS);

  const buckets: CleanerBucketSummary[] = [
    {
      id: "trash-spam",
      dayLabel: "Day 2",
      title: "Trash & Spam Purge",
      actionSummary: "Empty Trash & Spam folders",
      query: "in:trash OR in:spam",
      candidateCount: trashSpamCount,
      recoverableMb: trashSpamMb,
      reclaimsStorage: true,
      destructive: true,
      selectable: true,
    },
    {
      id: "attachments",
      dayLabel: "Day 7",
      title: "Heavy Attachments",
      actionSummary: "Trash unstarred files > 5 MB",
      query: "has:attachment larger:5M -is:starred",
      candidateCount: heavyAttachmentCount,
      recoverableMb: heavyAttachmentMb,
      reclaimsStorage: true,
      destructive: false,
      selectable: true,
    },
    {
      id: "categories",
      dayLabel: "Day 3",
      title: "Category Bulk Cleaner",
      actionSummary: "Clean Promotions, Social & Updates",
      query: "category:promotions OR category:social OR category:updates",
      candidateCount: categoryTotalCount,
      recoverableMb: categoryTotalMb,
      reclaimsStorage: true,
      destructive: false,
      selectable: true,
    },
    {
      id: "age-filter",
      dayLabel: "Day 4",
      title: "Age-Based Cleaner",
      actionSummary: "Trash unstarred mail older than 90d",
      query: "older_than:90d -is:starred",
      candidateCount: staleOver90dCount,
      recoverableMb: staleOver90dMb,
      reclaimsStorage: true,
      destructive: false,
      selectable: true,
    },
    {
      id: "workbench",
      dayLabel: "Day 0-1",
      title: "Unread Cleanup Workbench",
      actionSummary: "Mark non-VIP unread clusters as read",
      query: "is:unread -is:starred",
      candidateCount: unreadClusterCount,
      recoverableMb: 0,
      reclaimsStorage: false,
      destructive: false,
      selectable: true,
    },
    {
      id: "top-senders",
      dayLabel: "Day 6",
      title: "Top Senders Leaderboard",
      actionSummary: "Clear top high-volume unread senders",
      query: "is:unread -is:starred",
      candidateCount: topSendersUnread,
      recoverableMb: 0,
      reclaimsStorage: false,
      destructive: false,
      selectable: true,
    },
    {
      id: "vip-shield",
      dayLabel: "Day 5",
      title: "VIP / Whitelist Shield",
      actionSummary: `${shieldCoverage.activeRuleCount} active rules protect VIP & starred mail`,
      query: exclusionQuery || "-is:starred",
      candidateCount: shieldCoverage.protectedUnread,
      recoverableMb: 0,
      reclaimsStorage: false,
      destructive: false,
      selectable: false,
    },
  ];

  // Sum distinct storage reclaimable across Trash/Spam, Heavy Attachments, and Categories
  const totalRecoverableMb = roundOneDecimal(
    trashSpamMb + heavyAttachmentMb + categoryTotalMb
  );

  return {
    buckets,
    unreadBacklogCount: Math.max(unreadClusterCount, categoryUnreadCount),
    totalRecoverableMb,
    staleOver90dCount,
    activeVipRulesCount: shieldCoverage.activeRuleCount,
    vipProtectedUnreadCount: shieldCoverage.protectedUnread,
    storageUsedGb: INITIAL_STORAGE_USED_GB,
    quotaGb: ACCOUNT_QUOTA_GB,
  };
}

/**
 * Simulates the combined storage freed, message volume, and Gmail API batch plan
 * for the selected cleaner buckets.
 */
export function simulateCleanupSelection(
  buckets: CleanerBucketSummary[],
  selectedIds: Iterable<CleanerTabId>,
  storageUsedGb: number,
  quotaGb: number
): CleanupSimulation {
  const selectedSet = new Set(selectedIds);
  const chosen = buckets.filter((b) => b.selectable && selectedSet.has(b.id));

  const totalMessagesAffected = chosen.reduce((sum, b) => sum + b.candidateCount, 0);
  const freedMb = roundOneDecimal(chosen.reduce((sum, b) => sum + b.recoverableMb, 0));
  const freedGb = Number((freedMb / 1024).toFixed(2));

  const safeQuota = quotaGb > 0 ? quotaGb : ACCOUNT_QUOTA_GB;
  const safeUsed = Math.max(0, storageUsedGb);
  const projectedUsedGb = Number(Math.max(0, safeUsed - freedGb).toFixed(2));

  const usagePercentBefore = Number(Math.min(100, (safeUsed / safeQuota) * 100).toFixed(1));
  const usagePercentAfter = Number(
    Math.min(100, (projectedUsedGb / safeQuota) * 100).toFixed(1)
  );

  const combinedQueries = Array.from(new Set(chosen.map((b) => b.query)));

  return {
    selectedBucketsCount: chosen.length,
    totalMessagesAffected,
    freedMb,
    freedGb,
    projectedUsedGb,
    usagePercentBefore,
    usagePercentAfter,
    batchPlan: calculateBatchPlan(totalMessagesAffected),
    combinedQueries,
  };
}

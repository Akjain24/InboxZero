export type BatchActionKind =
  | "MARK_READ"
  | "ARCHIVE"
  | "TRASH"
  | "PERMANENT_DELETE";

export interface BatchAuditRun {
  id: string;
  executedAtIso: string;
  feature: string;
  query: string;
  actionKind: BatchActionKind;
  reversible: boolean;
  matchedCount: number;
  processedCount: number;
  pauseMs: number;
  retries429: number;
  elapsedMs: number;
}

export const INITIAL_BATCH_RUNS: BatchAuditRun[] = [
  {
    id: "run-markread-01",
    executedAtIso: "2026-12-27T18:40:00Z",
    feature: "MarkReadService",
    query: "is:unread -is:starred",
    actionKind: "MARK_READ",
    reversible: true,
    matchedCount: 12480,
    processedCount: 12480,
    pauseMs: 300,
    retries429: 0,
    elapsedMs: 10840,
  },
  {
    id: "run-category-02",
    executedAtIso: "2026-12-26T21:15:00Z",
    feature: "CategoryCleanerService",
    query: "category:promotions is:unread -is:starred",
    actionKind: "ARCHIVE",
    reversible: true,
    matchedCount: 6420,
    processedCount: 6420,
    pauseMs: 300,
    retries429: 1,
    elapsedMs: 6320,
  },
  {
    id: "run-agefilter-03",
    executedAtIso: "2026-12-25T14:05:00Z",
    feature: "AgeFilterService",
    query: "older_than:365d is:unread -is:starred",
    actionKind: "TRASH",
    reversible: true,
    matchedCount: 3190,
    processedCount: 3190,
    pauseMs: 300,
    retries429: 0,
    elapsedMs: 3140,
  },
  {
    id: "run-trashspam-04",
    executedAtIso: "2026-12-24T11:22:00Z",
    feature: "TrashSpamService",
    query: "in:trash OR in:spam",
    actionKind: "PERMANENT_DELETE",
    reversible: false,
    matchedCount: 1840,
    processedCount: 1840,
    pauseMs: 300,
    retries429: 0,
    elapsedMs: 1960,
  },
  {
    id: "run-topsenders-05",
    executedAtIso: "2026-12-22T09:50:00Z",
    feature: "TopSendersService",
    query: "from:store-news@amazon.in is:unread",
    actionKind: "TRASH",
    reversible: true,
    matchedCount: 2450,
    processedCount: 2450,
    pauseMs: 300,
    retries429: 2,
    elapsedMs: 3910,
  },
  {
    id: "run-attachments-06",
    executedAtIso: "2026-12-20T16:30:00Z",
    feature: "AttachmentFinderService",
    query: "has:attachment larger:10M -is:starred",
    actionKind: "ARCHIVE",
    reversible: true,
    matchedCount: 340,
    processedCount: 340,
    pauseMs: 300,
    retries429: 0,
    elapsedMs: 740,
  },
];

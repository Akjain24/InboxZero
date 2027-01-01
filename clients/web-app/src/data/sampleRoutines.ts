export type RoutineActionId = "MARK_READ" | "ARCHIVE" | "TRASH" | "PERMANENT_DELETE";

export type RoutineRuleKind =
  | "category_unread"
  | "category_inbox_aged"
  | "age_inbox"
  | "heavy_attachment"
  | "trash_spam";

export interface RoutineStep {
  id: string;
  label: string;
  ruleKind: RoutineRuleKind;
  category?: "promotions" | "social" | "updates";
  minAgeDays?: number;
  minSizeMb?: number;
  action: RoutineActionId;
  enabled: boolean;
  /** Baseline mailbox multiplier per matching sample item for realistic dry-run scale. */
  scaleFactor: number;
}

export interface CleanupRoutine {
  id: string;
  name: string;
  cadence: string;
  description: string;
  steps: RoutineStep[];
}

export interface RoutineSampleMessage {
  id: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  date: string;
  category: "promotions" | "social" | "updates" | "primary";
  unread: boolean;
  inInbox: boolean;
  inTrashOrSpam: boolean;
  starred: boolean;
  vip: boolean;
  ageDays: number;
  sizeMb: number;
  hasAttachment: boolean;
}

export const PROTECTED_VIPS = ["ceo@company.com", "@bank.com", "security@github.com"];

export const INITIAL_ROUTINE_MESSAGES: RoutineSampleMessage[] = [
  {
    id: "msg-promo-1",
    senderName: "CloudStore Weekly",
    senderEmail: "deals@cloudstore.example",
    subject: "Weekend hardware clearance ends Sunday",
    date: "2026-12-18",
    category: "promotions",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 14,
    sizeMb: 0.4,
    hasAttachment: false,
  },
  {
    id: "msg-promo-2",
    senderName: "DevConf Digest",
    senderEmail: "events@devconf.example",
    subject: "Call for proposals and early registration",
    date: "2026-10-02",
    category: "promotions",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 91,
    sizeMb: 0.6,
    hasAttachment: false,
  },
  {
    id: "msg-promo-starred",
    senderName: "Airline Rewards",
    senderEmail: "tickets@airline.example",
    subject: "Voucher code for April booking",
    date: "2026-11-11",
    category: "promotions",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: true,
    vip: false,
    ageDays: 51,
    sizeMb: 0.3,
    hasAttachment: false,
  },
  {
    id: "msg-updates-1",
    senderName: "CI Status Bot",
    senderEmail: "builds@ci-runner.example",
    subject: "Nightly build #4182 passed",
    date: "2026-08-19",
    category: "updates",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 135,
    sizeMb: 0.2,
    hasAttachment: false,
  },
  {
    id: "msg-updates-2",
    senderName: "Package Registry",
    senderEmail: "noreply@registry.example",
    subject: "Weekly dependency summary for 4 repositories",
    date: "2026-09-05",
    category: "updates",
    unread: false,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 118,
    sizeMb: 0.2,
    hasAttachment: false,
  },
  {
    id: "msg-updates-vip",
    senderName: "First National Bank",
    senderEmail: "alerts@bank.com",
    subject: "Monthly statement ready to download",
    date: "2026-08-10",
    category: "updates",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: true,
    ageDays: 144,
    sizeMb: 0.9,
    hasAttachment: true,
  },
  {
    id: "msg-social-1",
    senderName: "Design Forum",
    senderEmail: "digest@forum.example",
    subject: "14 new replies in Typography thread",
    date: "2026-12-10",
    category: "social",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 22,
    sizeMb: 0.3,
    hasAttachment: false,
  },
  {
    id: "msg-social-2",
    senderName: "Meetup Reminders",
    senderEmail: "info@meetup.example",
    subject: "Java Systems group meets Thursday",
    date: "2026-11-28",
    category: "social",
    unread: true,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 34,
    sizeMb: 0.2,
    hasAttachment: false,
  },
  {
    id: "msg-attach-1",
    senderName: "Loom Recording",
    senderEmail: "no-reply@loom.example",
    subject: "Sprint review walkthrough (1080p export)",
    date: "2026-09-14",
    category: "updates",
    unread: false,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 109,
    sizeMb: 28.4,
    hasAttachment: true,
  },
  {
    id: "msg-attach-2",
    senderName: "Release Artifacts",
    senderEmail: "artifacts@build.example",
    subject: "Linux x64 tarball and symbols",
    date: "2026-08-25",
    category: "updates",
    unread: false,
    inInbox: true,
    inTrashOrSpam: false,
    starred: false,
    vip: false,
    ageDays: 129,
    sizeMb: 16.8,
    hasAttachment: true,
  },
  {
    id: "msg-attach-vip",
    senderName: "CEO Office",
    senderEmail: "ceo@company.com",
    subject: "Q4 board deck final PDF",
    date: "2026-10-20",
    category: "primary",
    unread: false,
    inInbox: true,
    inTrashOrSpam: false,
    starred: true,
    vip: true,
    ageDays: 73,
    sizeMb: 14.2,
    hasAttachment: true,
  },
  {
    id: "msg-trash-1",
    senderName: "Bulk Mailer",
    senderEmail: "promo@bulk-sender.example",
    subject: "Expired catalog attachments",
    date: "2026-12-03",
    category: "promotions",
    unread: false,
    inInbox: false,
    inTrashOrSpam: true,
    starred: false,
    vip: false,
    ageDays: 29,
    sizeMb: 12.6,
    hasAttachment: true,
  },
  {
    id: "msg-trash-2",
    senderName: "Unknown Lottery",
    senderEmail: "winner@spam-domain.example",
    subject: "Claim notice (flagged spam)",
    date: "2026-12-20",
    category: "promotions",
    unread: true,
    inInbox: false,
    inTrashOrSpam: true,
    starred: false,
    vip: false,
    ageDays: 12,
    sizeMb: 1.4,
    hasAttachment: false,
  },
];

export const INITIAL_ROUTINES: CleanupRoutine[] = [
  {
    id: "weekly-hygiene",
    name: "Weekly Inbox Hygiene",
    cadence: "Weekly",
    description:
      "Clear unread Promotions, archive stale Updates older than 90 days, and optionally purge Trash and Spam.",
    steps: [
      {
        id: "step-promo-read",
        label: "Mark unread Promotions as read",
        ruleKind: "category_unread",
        category: "promotions",
        action: "MARK_READ",
        enabled: true,
        scaleFactor: 420,
      },
      {
        id: "step-updates-archive",
        label: "Archive Updates older than 90 days",
        ruleKind: "category_inbox_aged",
        category: "updates",
        minAgeDays: 90,
        action: "ARCHIVE",
        enabled: true,
        scaleFactor: 185,
      },
      {
        id: "step-heavy-archive",
        label: "Archive heavy attachments (> 10 MB)",
        ruleKind: "heavy_attachment",
        minSizeMb: 10,
        action: "ARCHIVE",
        enabled: true,
        scaleFactor: 14,
      },
      {
        id: "step-purge-trash",
        label: "Empty Trash and Spam",
        ruleKind: "trash_spam",
        action: "PERMANENT_DELETE",
        enabled: false,
        scaleFactor: 160,
      },
    ],
  },
  {
    id: "storage-recovery",
    name: "Storage Recovery Sweep",
    cadence: "Monthly",
    description:
      "Target large attachment threads (> 10 MB) and purge Trash and Spam to reclaim Gmail quota.",
    steps: [
      {
        id: "step-heavy-trash",
        label: "Move heavy attachments (> 10 MB) to Trash",
        ruleKind: "heavy_attachment",
        minSizeMb: 10,
        action: "TRASH",
        enabled: true,
        scaleFactor: 14,
      },
      {
        id: "step-aged-inbox-archive",
        label: "Archive inbox mail older than 120 days",
        ruleKind: "age_inbox",
        minAgeDays: 120,
        action: "ARCHIVE",
        enabled: true,
        scaleFactor: 210,
      },
      {
        id: "step-storage-purge",
        label: "Empty Trash and Spam",
        ruleKind: "trash_spam",
        action: "PERMANENT_DELETE",
        enabled: true,
        scaleFactor: 160,
      },
    ],
  },
  {
    id: "unread-zero-reset",
    name: "Unread Backlog Reset",
    cadence: "On demand",
    description:
      "Mark unread Promotions, Social, and aged Updates as read without archiving or deleting any message.",
    steps: [
      {
        id: "step-reset-promo",
        label: "Mark unread Promotions as read",
        ruleKind: "category_unread",
        category: "promotions",
        action: "MARK_READ",
        enabled: true,
        scaleFactor: 420,
      },
      {
        id: "step-reset-social",
        label: "Mark unread Social as read",
        ruleKind: "category_unread",
        category: "social",
        action: "MARK_READ",
        enabled: true,
        scaleFactor: 240,
      },
      {
        id: "step-reset-updates",
        label: "Mark Updates older than 90 days as read",
        ruleKind: "category_inbox_aged",
        category: "updates",
        minAgeDays: 90,
        action: "MARK_READ",
        enabled: true,
        scaleFactor: 185,
      },
    ],
  },
];

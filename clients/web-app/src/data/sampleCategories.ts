export type GmailCategoryId = "promotions" | "social" | "updates";
export type CategoryCleanActionId = "MARK_READ" | "ARCHIVE" | "TRASH";

export interface CategorySampleEmail {
  id: string;
  category: GmailCategoryId;
  senderName: string;
  senderEmail: string;
  subject: string;
  date: string;
  ageDays: number;
  sizeKb: number;
  unread: boolean;
  inInbox: boolean;
  trashed: boolean;
  starred: boolean;
}

export interface CategoryMeta {
  id: GmailCategoryId;
  label: string;
  query: string;
  description: string;
  /** Baseline total volume in a large mailbox; sample headers below represent the top preview slice. */
  baselineTotalCount: number;
  baselineUnreadCount: number;
  baselineInboxCount: number;
  baselineSizeMb: number;
}

export const GMAIL_CATEGORIES: CategoryMeta[] = [
  {
    id: "promotions",
    label: "Promotions",
    query: "category:promotions",
    description: "Retail deals, newsletters, product announcements, and digest emails.",
    baselineTotalCount: 8420,
    baselineUnreadCount: 6180,
    baselineInboxCount: 7910,
    baselineSizeMb: 412.6,
  },
  {
    id: "social",
    label: "Social",
    query: "category:social",
    description: "Connection requests, mentions, and activity notifications from social networks.",
    baselineTotalCount: 4150,
    baselineUnreadCount: 3290,
    baselineInboxCount: 3880,
    baselineSizeMb: 168.4,
  },
  {
    id: "updates",
    label: "Updates",
    query: "category:updates",
    description: "CI alerts, order receipts, billing notices, and automated status reports.",
    baselineTotalCount: 5640,
    baselineUnreadCount: 2840,
    baselineInboxCount: 4920,
    baselineSizeMb: 194.2,
  },
];

export const INITIAL_CATEGORY_EMAILS: CategorySampleEmail[] = [
  {
    id: "cat-promo-1",
    category: "promotions",
    senderName: "Amazon.in Deals",
    senderEmail: "store-news@amazon.in",
    subject: "Lightning Deals on mechanical keyboards and USB-C hubs",
    date: "Today, 06:15",
    ageDays: 0,
    sizeKb: 48,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-promo-2",
    category: "promotions",
    senderName: "Medium Daily Digest",
    senderEmail: "noreply@medium.com",
    subject: "Why Java Virtual Threads change batch processing | Level Up Coding",
    date: "Yesterday",
    ageDays: 1,
    sizeKb: 36,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-promo-3",
    category: "promotions",
    senderName: "Substack",
    senderEmail: "no-reply@substack.com",
    subject: "The Pragmatic Engineer: How Gmail batch APIs handle rate limits",
    date: "Nov 29",
    ageDays: 10,
    sizeKb: 54,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: true,
  },
  {
    id: "cat-promo-4",
    category: "promotions",
    senderName: "BookMyShow",
    senderEmail: "tickets@bookmyshow.com",
    subject: "Weekend releases and early-bird seat offers near you",
    date: "Nov 21",
    ageDays: 18,
    sizeKb: 62,
    unread: false,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-social-1",
    category: "social",
    senderName: "LinkedIn",
    senderEmail: "messages-noreply@linkedin.com",
    subject: "You appeared in 14 searches this week",
    date: "Today, 07:40",
    ageDays: 0,
    sizeKb: 28,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-social-2",
    category: "social",
    senderName: "LinkedIn Jobs",
    senderEmail: "jobalerts-noreply@linkedin.com",
    subject: "3 new backend engineering roles in Bengaluru match your profile",
    date: "2 days ago",
    ageDays: 2,
    sizeKb: 34,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-social-3",
    category: "social",
    senderName: "X Notifications",
    senderEmail: "notify@x.com",
    subject: "Recent highlights from accounts you follow",
    date: "Nov 27",
    ageDays: 12,
    sizeKb: 24,
    unread: false,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-social-4",
    category: "social",
    senderName: "Discord",
    senderEmail: "noreply@discord.com",
    subject: "You have 4 missed direct messages in Java Developers",
    date: "Nov 18",
    ageDays: 21,
    sizeKb: 19,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: true,
  },
  {
    id: "cat-updates-1",
    category: "updates",
    senderName: "GitHub Notifications",
    senderEmail: "notifications@github.com",
    subject: "[Akjain24/InboxZero] PR #5 merged: feat/ui-heavy-attachment-finder",
    date: "Today, 09:14",
    ageDays: 0,
    sizeKb: 16,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-updates-2",
    category: "updates",
    senderName: "Figma",
    senderEmail: "no-reply@figma.com",
    subject: "2 new comments in InboxZero Extension Popup v2",
    date: "Yesterday",
    ageDays: 1,
    sizeKb: 22,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "cat-updates-3",
    category: "updates",
    senderName: "Uber Receipts",
    senderEmail: "noreply@uber.com",
    subject: "Your Thursday morning trip with Uber",
    date: "Nov 30",
    ageDays: 9,
    sizeKb: 25,
    unread: false,
    inInbox: true,
    trashed: false,
    starred: true,
  },
  {
    id: "cat-updates-4",
    category: "updates",
    senderName: "Vercel",
    senderEmail: "notifications@vercel.com",
    subject: "Production deployment succeeded for inboxzero-web",
    date: "Nov 24",
    ageDays: 15,
    sizeKb: 18,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
];

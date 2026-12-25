export type GmailCategoryId = "promotions" | "social" | "updates";

export interface CategoryMeta {
  id: GmailCategoryId;
  label: string;
  query: string;
  hint: string;
}

export interface CategoryAgeSampleItem {
  id: string;
  category: GmailCategoryId;
  senderName: string;
  senderEmail: string;
  subject: string;
  ageDays: number;
  sizeKb: number;
  mailboxCount: number;
  unread: boolean;
  inInbox: boolean;
  trashed: boolean;
  starred: boolean;
}

export const GMAIL_CATEGORIES: CategoryMeta[] = [
  {
    id: "promotions",
    label: "Promotions",
    query: "category:promotions",
    hint: "Deals, digests, product launches",
  },
  {
    id: "social",
    label: "Social",
    query: "category:social",
    hint: "Network alerts, mentions, jobs",
  },
  {
    id: "updates",
    label: "Updates",
    query: "category:updates",
    hint: "CI runs, receipts, deploy logs",
  },
];

export const INITIAL_CATEGORY_AGE_SAMPLES: CategoryAgeSampleItem[] = [
  {
    id: "promo-amazon-105d",
    category: "promotions",
    senderName: "Amazon.in Deals",
    senderEmail: "store-news@amazon.in",
    subject: "Price drops on saved electronics and USB-C hubs",
    ageDays: 105,
    sizeKb: 58,
    mailboxCount: 2450,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "promo-medium-42d",
    category: "promotions",
    senderName: "Medium Daily Digest",
    senderEmail: "noreply@medium.com",
    subject: "10 Java concurrency patterns worth revisiting",
    ageDays: 42,
    sizeKb: 46,
    mailboxCount: 1860,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "promo-substack-12d",
    category: "promotions",
    senderName: "The Pragmatic Engineer",
    senderEmail: "no-reply@substack.com",
    subject: "How Gmail batch APIs handle rate limits",
    ageDays: 12,
    sizeKb: 54,
    mailboxCount: 1,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: true,
  },
  {
    id: "promo-coursera-465d",
    category: "promotions",
    senderName: "Coursera",
    senderEmail: "no-reply@m.coursera.org",
    subject: "Recommended distributed systems courses",
    ageDays: 465,
    sizeKb: 52,
    mailboxCount: 1680,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "social-linkedin-68d",
    category: "social",
    senderName: "LinkedIn",
    senderEmail: "messages-noreply@linkedin.com",
    subject: "Weekly network activity and 9 profile views",
    ageDays: 68,
    sizeKb: 31,
    mailboxCount: 1920,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "social-meetup-640d",
    category: "social",
    senderName: "Meetup",
    senderEmail: "info@meetup.com",
    subject: "3 upcoming Java User Group sessions",
    ageDays: 640,
    sizeKb: 41,
    mailboxCount: 1390,
    unread: false,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "social-discord-21d",
    category: "social",
    senderName: "Discord",
    senderEmail: "noreply@discord.com",
    subject: "4 missed direct messages in Java Developers",
    ageDays: 21,
    sizeKb: 19,
    mailboxCount: 1,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: true,
  },
  {
    id: "updates-github-14d",
    category: "updates",
    senderName: "GitHub Notifications",
    senderEmail: "notifications@github.com",
    subject: "[Akjain24/InboxZero] BatchExecutionService review",
    ageDays: 14,
    sizeKb: 22,
    mailboxCount: 940,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "updates-jira-290d",
    category: "updates",
    senderName: "Jira Cloud",
    senderEmail: "jira@atlassian.net",
    subject: "[CORE-412] Automated sprint digest summary",
    ageDays: 290,
    sizeKb: 38,
    mailboxCount: 1120,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "updates-vercel-164d",
    category: "updates",
    senderName: "Vercel",
    senderEmail: "notifications@vercel.com",
    subject: "Preview deployment ready for inboxzero-web",
    ageDays: 164,
    sizeKb: 20,
    mailboxCount: 780,
    unread: true,
    inInbox: true,
    trashed: false,
    starred: false,
  },
  {
    id: "updates-bank-410d",
    category: "updates",
    senderName: "HDFC Bank Alerts",
    senderEmail: "alerts@hdfcbank.net",
    subject: "Annual tax interest certificate available",
    ageDays: 410,
    sizeKb: 44,
    mailboxCount: 1,
    unread: false,
    inInbox: true,
    trashed: false,
    starred: true,
  },
];

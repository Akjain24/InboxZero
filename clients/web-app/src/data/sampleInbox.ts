export type MailCategory = "Promotions" | "Updates" | "Social" | "Primary";
export type AgeFilter = "all" | "30d" | "90d" | "365d";

export interface SampleHeader {
  id: string;
  subject: string;
  date: string;
  sizeKb: number;
}

export interface SenderCluster {
  id: string;
  senderName: string;
  senderEmail: string;
  domain: string;
  category: MailCategory;
  unreadCount: number;
  oldestDaysAgo: number;
  totalSizeMb: number;
  protectedVip: boolean;
  sampleHeaders: SampleHeader[];
}

export const INITIAL_CLUSTERS: SenderCluster[] = [
  {
    id: "github",
    senderName: "GitHub Notifications",
    senderEmail: "notifications@github.com",
    domain: "github.com",
    category: "Updates",
    unreadCount: 3840,
    oldestDaysAgo: 420,
    totalSizeMb: 46.2,
    protectedVip: false,
    sampleHeaders: [
      { id: "gh-1", subject: "[Akjain24/InboxZero] PR #1 merged: feat/day-0-reorganize-and-tests", date: "Today, 09:14", sizeKb: 14 },
      { id: "gh-2", subject: "Re: [spring-projects/spring-boot] Bump junit-jupiter to 5.11.3", date: "Yesterday", sizeKb: 18 },
      { id: "gh-3", subject: "Dependabot alert: update vite in /clients/web-app", date: "3 days ago", sizeKb: 11 },
    ],
  },
  {
    id: "linkedin",
    senderName: "LinkedIn",
    senderEmail: "messages-noreply@linkedin.com",
    domain: "linkedin.com",
    category: "Social",
    unreadCount: 2910,
    oldestDaysAgo: 510,
    totalSizeMb: 68.5,
    protectedVip: false,
    sampleHeaders: [
      { id: "li-1", subject: "You appeared in 14 searches this week", date: "Today, 07:40", sizeKb: 26 },
      { id: "li-2", subject: "3 new engineering roles in Bengaluru match your profile", date: "2 days ago", sizeKb: 31 },
      { id: "li-3", subject: "Rohan Sharma accepted your invitation", date: "5 days ago", sizeKb: 19 },
    ],
  },
  {
    id: "amazon",
    senderName: "Amazon.in Deals & Orders",
    senderEmail: "store-news@amazon.in",
    domain: "amazon.in",
    category: "Promotions",
    unreadCount: 2450,
    oldestDaysAgo: 380,
    totalSizeMb: 94.0,
    protectedVip: false,
    sampleHeaders: [
      { id: "amz-1", subject: "Lightning Deals on mechanical keyboards and USB-C hubs", date: "Today, 06:15", sizeKb: 44 },
      { id: "amz-2", subject: "Your order #408-9182734-1192837 has been delivered", date: "Nov 28", sizeKb: 22 },
      { id: "amz-3", subject: "Price drop on items in your Saved for Later list", date: "Nov 21", sizeKb: 39 },
    ],
  },
  {
    id: "medium",
    senderName: "Medium Daily Digest",
    senderEmail: "noreply@medium.com",
    domain: "medium.com",
    category: "Promotions",
    unreadCount: 1860,
    oldestDaysAgo: 290,
    totalSizeMb: 52.4,
    protectedVip: false,
    sampleHeaders: [
      { id: "med-1", subject: "Why Java Virtual Threads change batch processing | Level Up Coding", date: "Today, 05:30", sizeKb: 33 },
      { id: "med-2", subject: "Designing accessible light-mode interfaces without visual noise", date: "Yesterday", sizeKb: 29 },
      { id: "med-3", subject: "5 TypeScript patterns that prevent subtle state bugs", date: "Nov 29", sizeKb: 27 },
    ],
  },
  {
    id: "uber",
    senderName: "Uber Receipts",
    senderEmail: "noreply@uber.com",
    domain: "uber.com",
    category: "Updates",
    unreadCount: 1120,
    oldestDaysAgo: 610,
    totalSizeMb: 28.8,
    protectedVip: false,
    sampleHeaders: [
      { id: "ub-1", subject: "Your Thursday morning trip with Uber", date: "Nov 30", sizeKb: 25 },
      { id: "ub-2", subject: "Your Tuesday evening trip with Uber", date: "Nov 26", sizeKb: 24 },
      { id: "ub-3", subject: "Updated trip receipt for Nov 19", date: "Nov 19", sizeKb: 24 },
    ],
  },
  {
    id: "stripe",
    senderName: "Stripe Billing",
    senderEmail: "receipts@stripe.com",
    domain: "stripe.com",
    category: "Primary",
    unreadCount: 420,
    oldestDaysAgo: 180,
    totalSizeMb: 9.6,
    protectedVip: true,
    sampleHeaders: [
      { id: "st-1", subject: "Your receipt from Vercel Inc. (#2941-8812)", date: "Dec 1", sizeKb: 18 },
      { id: "st-2", subject: "Payment confirmation for domain renewal", date: "Nov 14", sizeKb: 16 },
      { id: "st-3", subject: "Invoice #1049 paid", date: "Oct 14", sizeKb: 17 },
    ],
  },
  {
    id: "figma",
    senderName: "Figma",
    senderEmail: "no-reply@figma.com",
    domain: "figma.com",
    category: "Updates",
    unreadCount: 940,
    oldestDaysAgo: 145,
    totalSizeMb: 21.3,
    protectedVip: false,
    sampleHeaders: [
      { id: "fg-1", subject: "2 new comments in InboxZero Extension Popup v2", date: "Yesterday", sizeKb: 21 },
      { id: "fg-2", subject: "Ananya mentioned you in Color Tokens", date: "Nov 27", sizeKb: 20 },
      { id: "fg-3", subject: "Weekly activity summary for your team", date: "Nov 24", sizeKb: 28 },
    ],
  },
  {
    id: "substack",
    senderName: "Substack",
    senderEmail: "no-reply@substack.com",
    domain: "substack.com",
    category: "Promotions",
    unreadCount: 740,
    oldestDaysAgo: 110,
    totalSizeMb: 34.1,
    protectedVip: false,
    sampleHeaders: [
      { id: "sub-1", subject: "The Pragmatic Engineer: How Gmail batch APIs handle rate limits", date: "Nov 29", sizeKb: 48 },
      { id: "sub-2", subject: "ByteByteGo: Scaling OAuth2 token stores", date: "Nov 22", sizeKb: 52 },
      { id: "sub-3", subject: "Frontend Focus #612", date: "Nov 15", sizeKb: 45 },
    ],
  },
];

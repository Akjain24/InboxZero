import { describe, expect, it } from "vitest";
import {
  buildAttachmentQuery,
  filterAttachmentEmails,
  formatSizeMb,
  summarizeAttachmentSelection,
  type HeavyAttachmentEmail,
} from "@/lib/attachmentPlan";

const FIXTURE: HeavyAttachmentEmail[] = [
  {
    id: "vid-1",
    senderName: "Loom",
    senderEmail: "no-reply@loom.com",
    subject: "Recording: Sprint review",
    date: "2026-10-12",
    attachmentName: "sprint-review-1080p.mp4",
    attachmentKind: "Video",
    sizeMb: 28.4,
    ageDays: 57,
    starred: false,
    protectedKeep: false,
    trashed: false,
  },
  {
    id: "pdf-starred",
    senderName: "Legal Ops",
    senderEmail: "legal@acme.test",
    subject: "Signed MSA",
    date: "2026-09-04",
    attachmentName: "acme-msa-signed.pdf",
    attachmentKind: "PDF",
    sizeMb: 12.6,
    ageDays: 95,
    starred: true,
    protectedKeep: true,
    trashed: false,
  },
  {
    id: "zip-1",
    senderName: "Build CI",
    senderEmail: "ci@github.com",
    subject: "Artifact bundle",
    date: "2026-11-18",
    attachmentName: "coverage-report.zip",
    attachmentKind: "Archive",
    sizeMb: 7.2,
    ageDays: 20,
    starred: false,
    protectedKeep: false,
    trashed: false,
  },
];

describe("attachmentPlan", () => {
  it("builds transparent Gmail attachment queries", () => {
    expect(
      buildAttachmentQuery({
        threshold: "5M",
        kind: "All",
        excludeStarred: true,
        search: "",
      })
    ).toBe("has:attachment larger:5M -is:starred");

    expect(
      buildAttachmentQuery({
        threshold: "25M",
        kind: "PDF",
        excludeStarred: false,
        search: "annual report",
      })
    ).toBe('has:attachment larger:25M filename:pdf "annual report"');
  });

  it("filters by threshold, kind, starred flag, and sorts largest first", () => {
    const allUnstarred = filterAttachmentEmails(FIXTURE, "5M", "All", true, "");
    expect(allUnstarred.map((i) => i.id)).toEqual(["vid-1", "zip-1"]);

    const over10 = filterAttachmentEmails(FIXTURE, "10M", "All", false, "");
    expect(over10.map((i) => i.id)).toEqual(["vid-1", "pdf-starred"]);

    const pdfs = filterAttachmentEmails(FIXTURE, "5M", "PDF", false, "");
    expect(pdfs).toHaveLength(1);
    expect(pdfs[0].id).toBe("pdf-starred");
  });

  it("excludes protected items from selection totals", () => {
    const selected = new Set(["vid-1", "pdf-starred", "zip-1"]);
    const summary = summarizeAttachmentSelection(FIXTURE, selected);
    expect(summary.activeCount).toBe(3);
    expect(summary.protectedCount).toBe(1);
    expect(summary.selectedCount).toBe(2);
    expect(summary.selectedSizeMb).toBeCloseTo(35.6, 1);
    expect(summary.batchPlan.totalBatches).toBe(1);
    expect(formatSizeMb(1536)).toBe("1.50 GB");
  });
});

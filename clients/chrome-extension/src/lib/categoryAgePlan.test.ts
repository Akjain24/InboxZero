import { describe, expect, it } from "vitest";
import { INITIAL_CATEGORY_AGE_SAMPLES } from "@/data/sampleCategoryAge";
import {
  applyBulkCleanToSample,
  buildBulkCleanQuery,
  parseAgeDays,
  summarizeAgePresets,
  summarizeCategories,
  summarizeSelection,
} from "@/lib/categoryAgePlan";

describe("categoryAgePlan", () => {
  it("builds Gmail queries matching Java CategoryCleanAction and AgeCleanAction", () => {
    expect(
      buildBulkCleanQuery({
        target: { kind: "category", category: "promotions" },
        action: "MARK_READ",
        excludeStarred: true,
      })
    ).toBe("category:promotions is:unread -is:starred");

    expect(
      buildBulkCleanQuery({
        target: { kind: "category", category: "social" },
        action: "ARCHIVE",
        excludeStarred: false,
      })
    ).toBe("category:social in:inbox");

    expect(
      buildBulkCleanQuery({
        target: { kind: "age", olderThanDays: 90 },
        action: "TRASH",
        excludeStarred: true,
      })
    ).toBe("older_than:90d -is:starred");
  });

  it("validates custom age thresholds", () => {
    expect(parseAgeDays(" 90 ")).toEqual({ ok: true, days: 90 });
    expect(parseAgeDays("")).toEqual({ ok: false, error: "Enter days (1–3,650)." });
    expect(parseAgeDays("0")).toEqual({ ok: false, error: "Must be at least 1 day." });
    expect(parseAgeDays("abc")).toEqual({
      ok: false,
      error: "Whole numbers only (e.g. 30, 90, 365).",
    });
    expect(parseAgeDays("4000")).toEqual({ ok: false, error: "Max 3,650 days." });
  });

  it("summarizes category and age counts while excluding starred emails", () => {
    const categories = summarizeCategories(INITIAL_CATEGORY_AGE_SAMPLES, "MARK_READ", true);
    expect(categories.find((c) => c.category.id === "promotions")?.matchingCount).toBe(5990);
    expect(categories.find((c) => c.category.id === "social")?.matchingCount).toBe(1920);
    expect(categories.find((c) => c.category.id === "updates")?.matchingCount).toBe(2840);

    const presets = summarizeAgePresets(INITIAL_CATEGORY_AGE_SAMPLES, "TRASH", true);
    const over365 = presets.find((p) => p.days === 365);
    expect(over365?.matchingCount).toBe(3070);

    const withStarred = summarizeSelection(
      INITIAL_CATEGORY_AGE_SAMPLES,
      { kind: "age", olderThanDays: 365 },
      "TRASH",
      false
    );
    const withoutStarred = summarizeSelection(
      INITIAL_CATEGORY_AGE_SAMPLES,
      { kind: "age", olderThanDays: 365 },
      "TRASH",
      true
    );
    expect(withStarred.totalCount - withoutStarred.totalCount).toBe(1);
    expect(withoutStarred.starredProtectedCount).toBe(1);
  });

  it("applies Mark Read, Archive, and Trash mutations cleanly", () => {
    const readRes = applyBulkCleanToSample(
      INITIAL_CATEGORY_AGE_SAMPLES,
      { kind: "category", category: "updates" },
      "MARK_READ",
      true
    );
    expect(readRes.affectedCount).toBe(2840);
    expect(
      summarizeSelection(
        readRes.updated,
        { kind: "category", category: "updates" },
        "MARK_READ",
        true
      ).totalCount
    ).toBe(0);

    const archiveRes = applyBulkCleanToSample(
      INITIAL_CATEGORY_AGE_SAMPLES,
      { kind: "age", olderThanDays: 180 },
      "ARCHIVE",
      true
    );
    expect(archiveRes.affectedCount).toBe(4190);
    const bankAfterArchive = archiveRes.updated.find((item) => item.id === "updates-bank-410d");
    expect(bankAfterArchive?.inInbox).toBe(true);

    const trashRes = applyBulkCleanToSample(
      INITIAL_CATEGORY_AGE_SAMPLES,
      { kind: "category", category: "social" },
      "TRASH",
      true
    );
    expect(trashRes.affectedCount).toBe(3310);
    expect(trashRes.updated.find((item) => item.id === "social-discord-21d")?.trashed).toBe(false);
  });
});

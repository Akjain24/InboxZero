import { describe, expect, it } from "vitest";
import { INITIAL_CATEGORY_EMAILS } from "@/data/sampleCategories";
import {
  applyCategoryActionToSample,
  buildCategoryQuery,
  calculateCategoryBatchPlan,
  matchesCategoryAction,
  summarizeCategoryCounts,
} from "./categoryPlan";

describe("buildCategoryQuery", () => {
  it("matches Java CategoryCleanAction.buildQuery syntax", () => {
    expect(
      buildCategoryQuery({ category: "promotions", action: "MARK_READ", excludeStarred: false })
    ).toBe("category:promotions is:unread");

    expect(
      buildCategoryQuery({ category: "social", action: "ARCHIVE", excludeStarred: false })
    ).toBe("category:social in:inbox");

    expect(
      buildCategoryQuery({ category: "updates", action: "TRASH", excludeStarred: false })
    ).toBe("category:updates");
  });

  it("appends -is:starred guard when excludeStarred is enabled", () => {
    expect(
      buildCategoryQuery({ category: "promotions", action: "MARK_READ", excludeStarred: true })
    ).toBe("category:promotions is:unread -is:starred");

    expect(
      buildCategoryQuery({ category: "updates", action: "TRASH", excludeStarred: true })
    ).toBe("category:updates -is:starred");
  });
});

describe("calculateCategoryBatchPlan", () => {
  it("computes batchModify call counts in chunks of 1,000 IDs", () => {
    expect(calculateCategoryBatchPlan(0)).toEqual({
      totalMessages: 0,
      totalBatches: 0,
      listPages: 0,
      estimatedSeconds: 0,
    });

    const plan = calculateCategoryBatchPlan(6180);
    expect(plan.totalMessages).toBe(6180);
    expect(plan.totalBatches).toBe(7);
    expect(plan.listPages).toBe(13);
    expect(plan.estimatedSeconds).toBeGreaterThan(0);
  });
});

describe("category matching and action execution", () => {
  it("respects starred protection and action preconditions", () => {
    const starredPromo = INITIAL_CATEGORY_EMAILS.find((e) => e.id === "cat-promo-3")!;
    expect(starredPromo.starred).toBe(true);

    expect(matchesCategoryAction(starredPromo, "promotions", "MARK_READ", true)).toBe(false);
    expect(matchesCategoryAction(starredPromo, "promotions", "MARK_READ", false)).toBe(true);

    const readPromo = INITIAL_CATEGORY_EMAILS.find((e) => e.id === "cat-promo-4")!;
    expect(readPromo.unread).toBe(false);
    expect(matchesCategoryAction(readPromo, "promotions", "MARK_READ", true)).toBe(false);
    expect(matchesCategoryAction(readPromo, "promotions", "ARCHIVE", true)).toBe(true);
  });

  it("updates sample state cleanly for MARK_READ, ARCHIVE, and TRASH", () => {
    const markRead = applyCategoryActionToSample(
      INITIAL_CATEGORY_EMAILS,
      "promotions",
      "MARK_READ",
      true
    );
    expect(markRead.affectedCount).toBe(2);

    const summaryAfterRead = summarizeCategoryCounts(
      markRead.updated,
      INITIAL_CATEGORY_EMAILS,
      "MARK_READ",
      true
    );
    const promoAfterRead = summaryAfterRead.find((s) => s.category.id === "promotions")!;
    expect(promoAfterRead.matchingCount).toBe(0);

    const archived = applyCategoryActionToSample(
      INITIAL_CATEGORY_EMAILS,
      "social",
      "ARCHIVE",
      true
    );
    expect(archived.affectedCount).toBe(3);

    const trashed = applyCategoryActionToSample(
      INITIAL_CATEGORY_EMAILS,
      "updates",
      "TRASH",
      true
    );
    expect(trashed.affectedCount).toBe(3);
  });
});

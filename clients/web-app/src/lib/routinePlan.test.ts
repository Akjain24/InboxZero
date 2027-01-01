import { describe, expect, it } from "vitest";
import {
  INITIAL_ROUTINE_MESSAGES,
  INITIAL_ROUTINES,
  type RoutineStep,
} from "@/data/sampleRoutines";
import {
  applyStepToSamples,
  buildRoutineStepQuery,
  evaluateRoutineStep,
  reorderSteps,
  summarizeRoutine,
} from "@/lib/routinePlan";

describe("routinePlan", () => {
  it("appends starred and VIP exclusions to non-trash queries", () => {
    const step: RoutineStep = {
      id: "promo-step",
      label: "Mark unread Promotions as read",
      ruleKind: "category_unread",
      category: "promotions",
      action: "MARK_READ",
      enabled: true,
      scaleFactor: 420,
    };

    expect(buildRoutineStepQuery(step, { skipStarred: true, protectVips: true })).toBe(
      "category:promotions is:unread -is:starred -from:ceo@company.com -from:@bank.com -from:security@github.com"
    );

    const trashStep: RoutineStep = {
      id: "trash-step",
      label: "Empty Trash and Spam",
      ruleKind: "trash_spam",
      action: "PERMANENT_DELETE",
      enabled: true,
      scaleFactor: 160,
    };

    expect(buildRoutineStepQuery(trashStep, { skipStarred: true, protectVips: true })).toBe(
      "in:trash OR in:spam"
    );
  });

  it("shields starred and VIP messages from routine step matches", () => {
    const updatesStep: RoutineStep = {
      id: "updates-aged",
      label: "Archive Updates older than 90 days",
      ruleKind: "category_inbox_aged",
      category: "updates",
      minAgeDays: 90,
      action: "ARCHIVE",
      enabled: true,
      scaleFactor: 185,
    };

    const guarded = evaluateRoutineStep(updatesStep, INITIAL_ROUTINE_MESSAGES, {
      skipStarred: true,
      protectVips: true,
    });
    const unguarded = evaluateRoutineStep(updatesStep, INITIAL_ROUTINE_MESSAGES, {
      skipStarred: false,
      protectVips: false,
    });

    expect(guarded.shieldedCount).toBe(1);
    expect(guarded.matchedSamples.some((m) => m.vip)).toBe(false);
    expect(unguarded.matchedSamples.length).toBe(guarded.matchedSamples.length + 1);
  });

  it("summarizes enabled steps, batch counts, and irreversibility flags", () => {
    const hygiene = INITIAL_ROUTINES[0];
    const safeSummary = summarizeRoutine(hygiene, INITIAL_ROUTINE_MESSAGES, {
      skipStarred: true,
      protectVips: true,
    });

    expect(safeSummary.enabledSteps).toHaveLength(3);
    expect(safeSummary.hasIrreversibleStep).toBe(false);
    expect(safeSummary.totalMessages).toBeGreaterThan(0);
    expect(safeSummary.totalBatches).toBeGreaterThan(0);

    const withPurge = {
      ...hygiene,
      steps: hygiene.steps.map((s) =>
        s.id === "step-purge-trash" ? { ...s, enabled: true } : s
      ),
    };
    const purgeSummary = summarizeRoutine(withPurge, INITIAL_ROUTINE_MESSAGES, {
      skipStarred: true,
      protectVips: true,
    });
    expect(purgeSummary.hasIrreversibleStep).toBe(true);
  });

  it("applies reversible and purge actions to sample messages and reorders steps", () => {
    const markStep = INITIAL_ROUTINES[0].steps[0];
    const afterMark = applyStepToSamples(INITIAL_ROUTINE_MESSAGES, markStep, {
      skipStarred: true,
      protectVips: true,
    });
    const starredPromo = afterMark.find((m) => m.id === "msg-promo-starred");
    const regularPromo = afterMark.find((m) => m.id === "msg-promo-1");
    expect(starredPromo?.unread).toBe(true);
    expect(regularPromo?.unread).toBe(false);

    const reordered = reorderSteps(INITIAL_ROUTINES[0].steps, 1, "up");
    expect(reordered[0].id).toBe(INITIAL_ROUTINES[0].steps[1].id);
  });
});

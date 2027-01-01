import {
  PROTECTED_VIPS,
  type CleanupRoutine,
  type RoutineActionId,
  type RoutineSampleMessage,
  type RoutineStep,
} from "@/data/sampleRoutines";
import { calculateBatchPlan, type BatchPlan } from "@/lib/batchPlan";

export interface RoutineGuards {
  skipStarred: boolean;
  protectVips: boolean;
}

export interface RoutineStepPreview {
  step: RoutineStep;
  query: string;
  matchedSamples: RoutineSampleMessage[];
  shieldedCount: number;
  estimatedMessages: number;
  estimatedSizeMb: number;
  batchPlan: BatchPlan;
}

export interface RoutinePlanSummary {
  enabledSteps: RoutineStepPreview[];
  allSteps: RoutineStepPreview[];
  totalMessages: number;
  totalShielded: number;
  totalSizeMb: number;
  totalBatches: number;
  estimatedSeconds: number;
  hasIrreversibleStep: boolean;
}

export const ACTION_META: Record<
  RoutineActionId,
  { label: string; shortLabel: string; irreversible: boolean }
> = {
  MARK_READ: {
    label: "Remove UNREAD label",
    shortLabel: "Mark Read",
    irreversible: false,
  },
  ARCHIVE: {
    label: "Archive (remove INBOX label)",
    shortLabel: "Archive",
    irreversible: false,
  },
  TRASH: {
    label: "Move to Trash (30-day recovery)",
    shortLabel: "Move to Trash",
    irreversible: false,
  },
  PERMANENT_DELETE: {
    label: "Permanent delete (cannot undo)",
    shortLabel: "Permanent Delete",
    irreversible: true,
  },
};

/**
 * Builds the Gmail search query for a routine step, applying VIP and starred exclusions
 * mirroring WhitelistShieldService, CategoryCleanerService, AgeFilterService,
 * AttachmentFinderService, and TrashSpamService.
 */
export function buildRoutineStepQuery(step: RoutineStep, guards: RoutineGuards): string {
  if (step.ruleKind === "trash_spam") {
    return "in:trash OR in:spam";
  }

  const parts: string[] = [];

  if (step.ruleKind === "category_unread") {
    parts.push(`category:${step.category ?? "promotions"}`, "is:unread");
  } else if (step.ruleKind === "category_inbox_aged") {
    parts.push(`category:${step.category ?? "updates"}`, `older_than:${step.minAgeDays ?? 90}d`);
    if (step.action === "ARCHIVE") {
      parts.push("in:inbox");
    } else if (step.action === "MARK_READ") {
      parts.push("is:unread");
    }
  } else if (step.ruleKind === "age_inbox") {
    parts.push(`older_than:${step.minAgeDays ?? 90}d`);
    parts.push(step.action === "MARK_READ" ? "is:unread" : "in:inbox");
  } else if (step.ruleKind === "heavy_attachment") {
    parts.push("has:attachment", `larger:${step.minSizeMb ?? 10}M`);
    if (step.action === "ARCHIVE") {
      parts.push("in:inbox");
    } else if (step.action === "MARK_READ") {
      parts.push("is:unread");
    }
  }

  if (guards.skipStarred) {
    parts.push("-is:starred");
  }
  if (guards.protectVips) {
    for (const vip of PROTECTED_VIPS) {
      parts.push(`-from:${vip}`);
    }
  }

  return parts.join(" ");
}

function matchesBaseCriteria(message: RoutineSampleMessage, step: RoutineStep): boolean {
  if (step.ruleKind === "trash_spam") {
    return message.inTrashOrSpam;
  }
  if (message.inTrashOrSpam) {
    return false;
  }

  if (step.action === "MARK_READ" && !message.unread) return false;
  if (step.action === "ARCHIVE" && !message.inInbox) return false;

  switch (step.ruleKind) {
    case "category_unread":
      return message.category === (step.category ?? "promotions");
    case "category_inbox_aged":
      return (
        message.category === (step.category ?? "updates") &&
        message.ageDays >= (step.minAgeDays ?? 90)
      );
    case "age_inbox":
      return message.ageDays >= (step.minAgeDays ?? 90);
    case "heavy_attachment":
      return message.hasAttachment && message.sizeMb >= (step.minSizeMb ?? 10);
    default:
      return false;
  }
}

function isShieldedByGuards(message: RoutineSampleMessage, guards: RoutineGuards): boolean {
  if (guards.skipStarred && message.starred) return true;
  if (guards.protectVips && message.vip) return true;
  return false;
}

export function evaluateRoutineStep(
  step: RoutineStep,
  messages: RoutineSampleMessage[],
  guards: RoutineGuards
): RoutineStepPreview {
  const baseMatches = messages.filter((msg) => matchesBaseCriteria(msg, step));
  const matchedSamples =
    step.ruleKind === "trash_spam"
      ? baseMatches
      : baseMatches.filter((msg) => !isShieldedByGuards(msg, guards));

  const shieldedCount = baseMatches.length - matchedSamples.length;
  const estimatedMessages = matchedSamples.length * step.scaleFactor;
  const estimatedSizeMb = Number(
    matchedSamples.reduce((sum, msg) => sum + msg.sizeMb * step.scaleFactor, 0).toFixed(1)
  );
  const batchPlan = calculateBatchPlan(estimatedMessages);

  return {
    step,
    query: buildRoutineStepQuery(step, guards),
    matchedSamples,
    shieldedCount,
    estimatedMessages,
    estimatedSizeMb,
    batchPlan,
  };
}

export function summarizeRoutine(
  routine: CleanupRoutine,
  messages: RoutineSampleMessage[],
  guards: RoutineGuards
): RoutinePlanSummary {
  const allSteps = routine.steps.map((step) => evaluateRoutineStep(step, messages, guards));
  const enabledSteps = allSteps.filter((preview) => preview.step.enabled);

  const totalMessages = enabledSteps.reduce((sum, p) => sum + p.estimatedMessages, 0);
  const totalShielded = enabledSteps.reduce((sum, p) => sum + p.shieldedCount, 0);
  const totalSizeMb = Number(
    enabledSteps.reduce((sum, p) => sum + p.estimatedSizeMb, 0).toFixed(1)
  );
  const totalBatches = enabledSteps.reduce((sum, p) => sum + p.batchPlan.totalBatches, 0);
  const estimatedSeconds = Number(
    enabledSteps.reduce((sum, p) => sum + p.batchPlan.estimatedSeconds, 0).toFixed(1)
  );
  const hasIrreversibleStep = enabledSteps.some(
    (p) => ACTION_META[p.step.action].irreversible && p.estimatedMessages > 0
  );

  return {
    enabledSteps,
    allSteps,
    totalMessages,
    totalShielded,
    totalSizeMb,
    totalBatches,
    estimatedSeconds,
    hasIrreversibleStep,
  };
}

export function applyStepToSamples(
  messages: RoutineSampleMessage[],
  step: RoutineStep,
  guards: RoutineGuards
): RoutineSampleMessage[] {
  const targetIds = new Set(
    evaluateRoutineStep(step, messages, guards).matchedSamples.map((msg) => msg.id)
  );
  if (targetIds.size === 0) return messages;

  if (step.action === "PERMANENT_DELETE") {
    return messages.filter((msg) => !targetIds.has(msg.id));
  }

  return messages.map((msg) => {
    if (!targetIds.has(msg.id)) return msg;
    if (step.action === "MARK_READ") {
      return { ...msg, unread: false };
    }
    if (step.action === "ARCHIVE") {
      return { ...msg, inInbox: false };
    }
    return { ...msg, inInbox: false, inTrashOrSpam: true };
  });
}

export function reorderSteps(
  steps: RoutineStep[],
  index: number,
  direction: "up" | "down"
): RoutineStep[] {
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= steps.length) {
    return steps;
  }
  const copy = [...steps];
  const [moved] = copy.splice(index, 1);
  copy.splice(targetIndex, 0, moved);
  return copy;
}

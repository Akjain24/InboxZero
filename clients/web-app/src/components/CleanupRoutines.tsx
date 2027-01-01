import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  INITIAL_ROUTINE_MESSAGES,
  INITIAL_ROUTINES,
  PROTECTED_VIPS,
  type CleanupRoutine,
  type RoutineActionId,
  type RoutineSampleMessage,
  type RoutineStep,
} from "@/data/sampleRoutines";
import { formatSizeMb } from "@/lib/attachmentPlan";
import { formatCount, GMAIL_MODIFY_SCOPE } from "@/lib/batchPlan";
import {
  ACTION_META,
  applyStepToSamples,
  reorderSteps,
  summarizeRoutine,
  type RoutineGuards,
} from "@/lib/routinePlan";
import { cn } from "@/lib/utils";

type CustomPresetType = "category_social" | "age_120" | "heavy_25";

interface UndoSnapshot {
  messages: RoutineSampleMessage[];
  routineName: string;
  stepsRun: number;
  affectedMessages: number;
  elapsedSec: string;
  irreversibleUsed: boolean;
}

interface RunningRoutineState {
  routineName: string;
  currentStepIndex: number;
  totalSteps: number;
  currentStepLabel: string;
  processedMessages: number;
  totalMessages: number;
}

export function CleanupRoutines() {
  const [routines, setRoutines] = useState<CleanupRoutine[]>(INITIAL_ROUTINES);
  const [activeRoutineId, setActiveRoutineId] = useState<string>(INITIAL_ROUTINES[0].id);
  const [messages, setMessages] = useState<RoutineSampleMessage[]>(INITIAL_ROUTINE_MESSAGES);
  const [guards, setGuards] = useState<RoutineGuards>({
    skipStarred: true,
    protectVips: true,
  });

  const [inspectedStepId, setInspectedStepId] = useState<string>(
    INITIAL_ROUTINES[0].steps[0].id
  );
  const [showAddStep, setShowAddStep] = useState(false);
  const [customPreset, setCustomPreset] = useState<CustomPresetType>("category_social");
  const [customAction, setCustomAction] = useState<Exclude<RoutineActionId, "PERMANENT_DELETE">>(
    "MARK_READ"
  );

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState("");
  const [running, setRunning] = useState<RunningRoutineState | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const timerRef = useRef<number | null>(null);
  const customStepSeqRef = useRef(1);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const activeRoutine = useMemo(
    () => routines.find((r) => r.id === activeRoutineId) ?? routines[0],
    [routines, activeRoutineId]
  );

  const summary = useMemo(
    () => summarizeRoutine(activeRoutine, messages, guards),
    [activeRoutine, messages, guards]
  );

  const inspectedPreview = useMemo(
    () =>
      summary.allSteps.find((p) => p.step.id === inspectedStepId) ??
      summary.allSteps[0] ??
      null,
    [summary.allSteps, inspectedStepId]
  );

  function cancelExecution() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  function selectRoutine(id: string) {
    if (running !== null) return;
    setActiveRoutineId(id);
    const next = routines.find((r) => r.id === id);
    if (next && next.steps.length > 0) {
      setInspectedStepId(next.steps[0].id);
    }
  }

  function updateActiveSteps(updater: (steps: RoutineStep[]) => RoutineStep[]) {
    setRoutines((prev) =>
      prev.map((routine) =>
        routine.id === activeRoutine.id
          ? { ...routine, steps: updater(routine.steps) }
          : routine
      )
    );
  }

  function handleToggleStep(stepId: string) {
    updateActiveSteps((steps) =>
      steps.map((s) => (s.id === stepId ? { ...s, enabled: !s.enabled } : s))
    );
  }

  function handleMoveStep(index: number, direction: "up" | "down") {
    updateActiveSteps((steps) => reorderSteps(steps, index, direction));
  }

  function handleRemoveStep(stepId: string) {
    updateActiveSteps((steps) => steps.filter((s) => s.id !== stepId));
  }

  function handleAddCustomStep() {
    const id = `custom-${customStepSeqRef.current++}`;
    let newStep: RoutineStep;

    if (customPreset === "category_social") {
      newStep = {
        id,
        label: `${ACTION_META[customAction].shortLabel} Social mail`,
        ruleKind: "category_unread",
        category: "social",
        action: customAction,
        enabled: true,
        scaleFactor: 240,
      };
    } else if (customPreset === "age_120") {
      newStep = {
        id,
        label: `${ACTION_META[customAction].shortLabel} mail older than 120 days`,
        ruleKind: "age_inbox",
        minAgeDays: 120,
        action: customAction,
        enabled: true,
        scaleFactor: 210,
      };
    } else {
      newStep = {
        id,
        label: `${ACTION_META[customAction].shortLabel} attachments (> 25 MB)`,
        ruleKind: "heavy_attachment",
        minSizeMb: 25,
        action: customAction,
        enabled: true,
        scaleFactor: 10,
      };
    }

    updateActiveSteps((steps) => [...steps, newStep]);
    setInspectedStepId(id);
    setShowAddStep(false);
  }

  function openConfirmDialog() {
    setPurgeConfirmText("");
    setConfirmOpen(true);
  }

  function handleConfirmExecute() {
    const executableSteps = summary.enabledSteps.filter((p) => p.estimatedMessages > 0);
    if (executableSteps.length === 0 || running !== null) return;
    if (summary.hasIrreversibleStep && purgeConfirmText.trim().toUpperCase() !== "DELETE") {
      return;
    }

    setConfirmOpen(false);
    setUndoSnapshot(null);

    const snapshot = messages.map((m) => ({ ...m }));
    const totalMessages = executableSteps.reduce((sum, p) => sum + p.estimatedMessages, 0);
    const totalSteps = executableSteps.length;
    const irreversibleUsed = summary.hasIrreversibleStep;
    const routineName = activeRoutine.name;
    const activeGuards = { ...guards };
    const startedAt = performance.now();

    let stepIdx = 0;
    let processed = 0;

    setRunning({
      routineName,
      currentStepIndex: 1,
      totalSteps,
      currentStepLabel: executableSteps[0].step.label,
      processedMessages: 0,
      totalMessages,
    });

    const runNextStep = () => {
      const current = executableSteps[stepIdx];
      processed += current.estimatedMessages;

      setMessages((prev) => applyStepToSamples(prev, current.step, activeGuards));

      stepIdx += 1;
      if (stepIdx >= totalSteps) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setRunning(null);
        setUndoSnapshot({
          messages: snapshot,
          routineName,
          stepsRun: totalSteps,
          affectedMessages: totalMessages,
          elapsedSec,
          irreversibleUsed,
        });
        timerRef.current = null;
        return;
      }

      setRunning({
        routineName,
        currentStepIndex: stepIdx + 1,
        totalSteps,
        currentStepLabel: executableSteps[stepIdx].step.label,
        processedMessages: processed,
        totalMessages,
      });

      timerRef.current = window.setTimeout(runNextStep, 180);
    };

    timerRef.current = window.setTimeout(runNextStep, 180);
  }

  function handleUndo() {
    if (!undoSnapshot || undoSnapshot.irreversibleUsed) return;
    setMessages(undoSnapshot.messages);
    setUndoSnapshot(null);
  }

  function handleResetSample() {
    cancelExecution();
    setConfirmOpen(false);
    setUndoSnapshot(null);
    setRoutines(INITIAL_ROUTINES);
    setActiveRoutineId(INITIAL_ROUTINES[0].id);
    setInspectedStepId(INITIAL_ROUTINES[0].steps[0].id);
    setMessages(INITIAL_ROUTINE_MESSAGES);
    setGuards({ skipStarred: true, protectVips: true });
  }

  const canConfirmExecution =
    !summary.hasIrreversibleStep || purgeConfirmText.trim().toUpperCase() === "DELETE";

  return (
    <div className="space-y-6">
      {/* Header & Routine Selector */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Cleanup Routines
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Chain InboxZero filters into repeatable, dry-run verified routines with VIP and starred
            protections enforced before every batch call.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetSample}
            disabled={running !== null}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset sample
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={summary.totalMessages === 0 || running !== null}
            onClick={openConfirmDialog}
          >
            <Play className="h-3.5 w-3.5" />
            {summary.enabledSteps.length > 0
              ? `Run Routine (${summary.enabledSteps.length} ${
                  summary.enabledSteps.length === 1 ? "step" : "steps"
                })`
              : "Enable a step"}
          </Button>
        </div>
      </div>

      {/* Routine Switcher */}
      <div
        className="grid grid-cols-1 gap-3 md:grid-cols-3"
        role="radiogroup"
        aria-label="Cleanup routine presets"
      >
        {routines.map((routine) => {
          const active = routine.id === activeRoutine.id;
          const enabledCount = routine.steps.filter((s) => s.enabled).length;
          return (
            <button
              key={routine.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={running !== null}
              onClick={() => selectRoutine(routine.id)}
              className={cn(
                "flex flex-col justify-between rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-[#0F766E] bg-card shadow-sm"
                  : "border-border bg-card/70 hover:bg-card"
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{routine.name}</span>
                  <Badge variant={active ? "accent" : "neutral"} className="font-mono">
                    {routine.cadence}
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {routine.description}
                </p>
              </div>
              <p className="mt-3 font-mono text-xs tabular-nums text-muted-foreground">
                {enabledCount} of {routine.steps.length} steps active
              </p>
            </button>
          );
        })}
      </div>

      {/* Dry-Run KPI Summary Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Routine dry-run metrics">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Active steps</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {summary.enabledSteps.length} / {summary.allSteps.length}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {summary.hasIrreversibleStep ? "Includes Trash/Spam purge" : "Reversible label steps"}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Matched messages</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {formatCount(summary.totalMessages)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">
            {summary.totalShielded} sample {summary.totalShielded === 1 ? "item" : "items"} shielded
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Storage footprint</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F766E]">
            {formatSizeMb(summary.totalSizeMb)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Across enabled steps</p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Gmail API batches</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {formatCount(summary.totalBatches)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">
            {summary.totalBatches > 0
              ? `~${summary.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "No API calls queued"}
          </p>
        </Card>
      </section>

      {/* Progress / Completion Banners */}
      <AnimatePresence>
        {running && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
            aria-live="polite"
            className="rounded-lg border border-border bg-card p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Running {running.routineName} · Step{" "}
                  <span className="font-mono tabular-nums">
                    {running.currentStepIndex}/{running.totalSteps}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">{running.currentStepLabel}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {formatCount(running.processedMessages)} / {formatCount(running.totalMessages)}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={cancelExecution}>
                  Stop
                </Button>
              </div>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-secondary">
              <motion.div
                className="h-full bg-primary"
                initial={{ width: 0 }}
                animate={{
                  width: `${Math.min(
                    100,
                    Math.round((running.processedMessages / running.totalMessages) * 100)
                  )}%`,
                }}
                transition={{ duration: 0.15, ease: "easeOut" }}
              />
            </div>
          </motion.div>
        )}

        {undoSnapshot && !running && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
            role="status"
            className="flex flex-col gap-2 rounded-lg border border-[#15803D]/30 bg-[#15803D]/10 px-4 py-3 text-sm text-[#166534] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Completed <span className="font-semibold">{undoSnapshot.routineName}</span>:{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatCount(undoSnapshot.affectedMessages)}
                </span>{" "}
                emails processed across{" "}
                <span className="font-mono tabular-nums">{undoSnapshot.stepsRun}</span> steps in{" "}
                <span className="font-mono tabular-nums">{undoSnapshot.elapsedSec}s</span>.
                {undoSnapshot.irreversibleUsed
                  ? " Permanent Trash/Spam purge cannot be undone."
                  : ""}
              </span>
            </div>
            {!undoSnapshot.irreversibleUsed && (
              <Button type="button" size="sm" variant="outline" onClick={handleUndo}>
                Undo
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Split View: Ordered Steps + Live Sample Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Safety Guards + Step Queue */}
        <Card className="flex flex-col lg:col-span-7">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-[#0F766E]" />
              <h3 className="text-sm font-semibold text-foreground">Ordered Routine Steps</h3>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={guards.skipStarred}
                  disabled={running !== null}
                  onChange={(e) =>
                    setGuards((prev) => ({ ...prev, skipStarred: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-border accent-[#0F766E]"
                />
                <span>Skip starred</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={guards.protectVips}
                  disabled={running !== null}
                  onChange={(e) =>
                    setGuards((prev) => ({ ...prev, protectVips: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-border accent-[#0F766E]"
                />
                <span>Protect VIPs ({PROTECTED_VIPS.length})</span>
              </label>
            </div>
          </div>

          {summary.allSteps.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-semibold text-foreground">No steps in this routine</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add a cleanup step below or reset the sample routine.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Routine steps">
              {summary.allSteps.map((preview, idx) => {
                const { step } = preview;
                const meta = ACTION_META[step.action];
                const isInspected = inspectedPreview?.step.id === step.id;

                return (
                  <li
                    key={step.id}
                    className={cn(
                      "flex flex-col gap-3 px-5 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between",
                      isInspected ? "bg-[#0F766E]/[0.05]" : "hover:bg-secondary/40",
                      !step.enabled && "opacity-65"
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={step.enabled}
                        disabled={running !== null}
                        onChange={() => handleToggleStep(step.id)}
                        aria-label={`Enable ${step.label}`}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-[#0F766E]"
                      />
                      <button
                        type="button"
                        onClick={() => setInspectedStepId(step.id)}
                        aria-pressed={isInspected}
                        className="min-w-0 space-y-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {idx + 1}.
                          </span>
                          <span className="text-sm font-medium text-foreground">{step.label}</span>
                          <Badge
                            variant={meta.irreversible ? "error" : "neutral"}
                            className="text-[11px]"
                          >
                            {meta.shortLabel}
                          </Badge>
                        </div>
                        <code className="block truncate font-mono text-xs text-muted-foreground">
                          {preview.query}
                        </code>
                      </button>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatCount(preview.estimatedMessages)}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatSizeMb(preview.estimatedSizeMb)} · {preview.batchPlan.totalBatches}{" "}
                          {preview.batchPlan.totalBatches === 1 ? "call" : "calls"}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0 || running !== null}
                          onClick={() => handleMoveStep(idx, "up")}
                          aria-label={`Move ${step.label} up`}
                          className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === summary.allSteps.length - 1 || running !== null}
                          onClick={() => handleMoveStep(idx, "down")}
                          aria-label={`Move ${step.label} down`}
                          className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={running !== null || summary.allSteps.length <= 1}
                          onClick={() => handleRemoveStep(step.id)}
                          aria-label={`Remove ${step.label}`}
                          className="rounded p-1 text-muted-foreground hover:bg-[#B91C1C]/10 hover:text-[#991B1B] disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Add Custom Step */}
          <div className="border-t border-border px-5 py-3">
            {showAddStep ? (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <select
                  aria-label="Step filter preset"
                  value={customPreset}
                  onChange={(e) => setCustomPreset(e.target.value as CustomPresetType)}
                  className="h-9 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="category_social">Social unread messages</option>
                  <option value="age_120">Inbox mail older than 120d</option>
                  <option value="heavy_25">Attachments larger than 25 MB</option>
                </select>

                <select
                  aria-label="Step action"
                  value={customAction}
                  onChange={(e) =>
                    setCustomAction(
                      e.target.value as Exclude<RoutineActionId, "PERMANENT_DELETE">
                    )
                  }
                  className="h-9 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="MARK_READ">Mark Read</option>
                  <option value="ARCHIVE">Archive</option>
                  <option value="TRASH">Move to Trash</option>
                </select>

                <div className="flex items-center gap-2 sm:ml-auto">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowAddStep(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={handleAddCustomStep}>
                    Add Step
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={running !== null}
                onClick={() => setShowAddStep(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Step
              </Button>
            )}
          </div>
        </Card>

        {/* Right: Dry-Run Sample Header Inspector */}
        <Card className="flex flex-col lg:col-span-5">
          <div className="border-b border-border px-5 py-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Step Dry-Run Preview</h3>
              {inspectedPreview && (
                <Badge variant="neutral" className="font-mono tabular-nums">
                  {inspectedPreview.matchedSamples.length} sample{" "}
                  {inspectedPreview.matchedSamples.length === 1 ? "match" : "matches"}
                </Badge>
              )}
            </div>
            {inspectedPreview && (
              <p className="mt-1 text-xs text-muted-foreground">
                {inspectedPreview.step.label} ·{" "}
                <span className="font-mono tabular-nums">
                  {formatCount(inspectedPreview.estimatedMessages)}
                </span>{" "}
                estimated mailbox matches
              </p>
            )}
          </div>

          <div className="flex-1 p-5">
            {!inspectedPreview || inspectedPreview.matchedSamples.length === 0 ? (
              <div className="rounded-md border border-border bg-secondary/40 px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">No matching sample messages</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  All messages matching this step are already cleaned or protected by VIP and
                  starred guards.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {inspectedPreview.matchedSamples.map((sample) => (
                  <div
                    key={sample.id}
                    className="rounded-md border border-border bg-secondary/30 px-3.5 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {sample.subject}
                      </p>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatSizeMb(sample.sizeMb)}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                      {sample.senderEmail} · {sample.date}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {inspectedPreview && inspectedPreview.shieldedCount > 0 && (
              <div className="mt-4 flex items-center gap-2 rounded-md border border-[#0F766E]/30 bg-[#0F766E]/10 px-3 py-2 text-xs text-[#0F766E]">
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>
                  <span className="font-mono font-semibold tabular-nums">
                    {inspectedPreview.shieldedCount}
                  </span>{" "}
                  starred or VIP sample message(s) excluded by safety guards.
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-border bg-secondary/30 px-5 py-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
              <span>
                Header-only inspection (<code className="font-mono">{GMAIL_MODIFY_SCOPE}</code>).
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Execution Confirmation Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogTitle>Confirm Routine Execution</DialogTitle>
          <DialogDescription>
            Review the exact Gmail queries and batch totals for{" "}
            <span className="font-semibold text-foreground">{activeRoutine.name}</span>.
          </DialogDescription>

          <div className="mt-4 max-h-60 space-y-2 overflow-y-auto pr-1">
            {summary.enabledSteps
              .filter((p) => p.estimatedMessages > 0)
              .map((p, index) => (
                <div
                  key={p.step.id}
                  className="rounded-md border border-border bg-secondary/40 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      {index + 1}. {p.step.label}
                    </span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatCount(p.estimatedMessages)} msgs
                    </span>
                  </div>
                  <code className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                    {p.query}
                  </code>
                </div>
              ))}
          </div>

          {summary.hasIrreversibleStep && (
            <div className="mt-4 space-y-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 p-3 text-xs text-[#991B1B]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  This routine includes permanent deletion of Trash and Spam. Deleted messages
                  cannot be recovered.
                </span>
              </div>
              <label className="block text-[11px] font-medium text-[#991B1B]">
                Type <code className="font-mono font-semibold">DELETE</code> to confirm:
                <input
                  type="text"
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="mt-1.5 w-full rounded border border-[#B91C1C]/40 bg-card px-2.5 py-1.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C]"
                />
              </label>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3">
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {formatCount(summary.totalMessages)} total · {formatCount(summary.totalBatches)}{" "}
              API calls
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant={summary.hasIrreversibleStep ? "destructive" : "default"}
                disabled={!canConfirmExecution}
                onClick={handleConfirmExecute}
              >
                {summary.hasIrreversibleStep ? "Confirm & Purge" : "Confirm & Run"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

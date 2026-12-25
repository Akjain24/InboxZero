import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Inbox,
  Layers,
  MailCheck,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  INITIAL_CATEGORY_AGE_SAMPLES,
  type CategoryAgeSampleItem,
  type GmailCategoryId,
} from "@/data/sampleCategoryAge";
import { MAX_BATCH_SIZE } from "@/lib/batchPlan";
import {
  applyBulkCleanToSample,
  BULK_CLEAN_ACTIONS,
  buildBulkCleanQuery,
  calculateBatchPlan,
  formatCount,
  formatSizeMb,
  getBulkActionMeta,
  getCategoryMeta,
  parseAgeDays,
  summarizeAgePresets,
  summarizeCategories,
  summarizeSelection,
  type BulkCleanActionId,
  type CategoryAgeMode,
  type CleanTarget,
} from "@/lib/categoryAgePlan";
import { runLiveBatchModify } from "@/lib/extensionBridge";
import { cn } from "@/lib/utils";

interface CategoryAgePanelProps {
  inExtension: boolean;
  liveMode: boolean;
}

interface RunningState {
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
}

interface UndoState {
  previousItems: CategoryAgeSampleItem[];
  actionLabel: string;
  affectedCount: number;
  elapsedSec: string;
}

function getActionIcon(actionId: BulkCleanActionId) {
  switch (actionId) {
    case "MARK_READ":
      return MailCheck;
    case "ARCHIVE":
      return Archive;
    case "TRASH":
      return Trash2;
  }
}

export function CategoryAgePanel({ inExtension, liveMode }: CategoryAgePanelProps) {
  const [subMode, setSubMode] = useState<CategoryAgeMode>("category");
  const [items, setItems] = useState<CategoryAgeSampleItem[]>(INITIAL_CATEGORY_AGE_SAMPLES);
  const [selectedCategory, setSelectedCategory] = useState<GmailCategoryId>("promotions");
  const [olderThanDays, setOlderThanDays] = useState<number>(90);
  const [daysInput, setDaysInput] = useState<string>("90");
  const [daysError, setDaysError] = useState<string | null>(null);
  const [action, setAction] = useState<BulkCleanActionId>("MARK_READ");
  const [excludeStarred, setExcludeStarred] = useState<boolean>(true);

  const [confirming, setConfirming] = useState<boolean>(false);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const target: CleanTarget = useMemo(
    () =>
      subMode === "category"
        ? { kind: "category", category: selectedCategory }
        : { kind: "age", olderThanDays },
    [subMode, selectedCategory, olderThanDays]
  );

  const actionMeta = useMemo(() => getBulkActionMeta(action), [action]);

  const liveQuery = useMemo(
    () => buildBulkCleanQuery({ target, action, excludeStarred }),
    [target, action, excludeStarred]
  );

  const categorySummaries = useMemo(
    () => summarizeCategories(items, action, excludeStarred),
    [items, action, excludeStarred]
  );

  const agePresetSummaries = useMemo(
    () => summarizeAgePresets(items, action, excludeStarred),
    [items, action, excludeStarred]
  );

  const selection = useMemo(
    () => summarizeSelection(items, target, action, excludeStarred),
    [items, target, action, excludeStarred]
  );

  const batchPlan = useMemo(
    () => calculateBatchPlan(selection.totalCount),
    [selection.totalCount]
  );

  function cancelRunningPreview() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  function handleApplyCustomDays(event: FormEvent) {
    event.preventDefault();
    const parsed = parseAgeDays(daysInput);
    if (!parsed.ok) {
      setDaysError(parsed.error);
      return;
    }
    setDaysError(null);
    setConfirming(false);
    setOlderThanDays(parsed.days);
  }

  function handleSelectAgePreset(days: number) {
    setConfirming(false);
    setDaysError(null);
    setOlderThanDays(days);
    setDaysInput(String(days));
  }

  async function handleConfirmRun() {
    if (running !== null) return;
    if (!(liveMode && inExtension) && selection.totalCount === 0) return;

    setConfirming(false);
    setErrorMessage(null);
    setUndoState(null);

    if (liveMode && inExtension) {
      setRunning({
        totalMessages: Math.max(1, selection.totalCount),
        processedMessages: 0,
        currentBatch: 1,
        totalBatches: Math.max(1, batchPlan.totalBatches),
      });
      try {
        const result = await runLiveBatchModify(
          liveQuery,
          actionMeta.addLabelIds,
          actionMeta.removeLabelIds
        );
        setRunning(null);
        setUndoState({
          previousItems: items.map((item) => ({ ...item })),
          actionLabel: actionMeta.shortLabel,
          affectedCount: result.processedCount,
          elapsedSec: (result.elapsedMs / 1000).toFixed(1),
        });
      } catch (err: unknown) {
        setRunning(null);
        setErrorMessage(err instanceof Error ? err.message : "Gmail API request failed.");
      }
      return;
    }

    const snapshot = items.map((item) => ({ ...item }));
    const total = selection.totalCount;
    const totalBatches = batchPlan.totalBatches;
    const startedAt = performance.now();

    let batch = 1;
    let processed = 0;

    setRunning({
      totalMessages: total,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches,
    });

    const step = () => {
      const chunk = Math.min(MAX_BATCH_SIZE, total - processed);
      processed += chunk;

      setRunning({
        totalMessages: total,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches,
      });

      if (batch >= totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        const applied = applyBulkCleanToSample(snapshot, target, action, excludeStarred);
        setItems(applied.updated);
        setRunning(null);
        setUndoState({
          previousItems: snapshot,
          actionLabel: actionMeta.shortLabel,
          affectedCount: applied.affectedCount,
          elapsedSec,
        });
        timerRef.current = null;
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(step, 120);
    };

    timerRef.current = window.setTimeout(step, 120);
  }

  function handleUndo() {
    if (!undoState) return;
    setItems(undoState.previousItems);
    setUndoState(null);
  }

  function handleResetSample() {
    cancelRunningPreview();
    setConfirming(false);
    setErrorMessage(null);
    setUndoState(null);
    setDaysError(null);
    setItems(INITIAL_CATEGORY_AGE_SAMPLES);
    setSelectedCategory("promotions");
    setOlderThanDays(90);
    setDaysInput("90");
    setAction("MARK_READ");
    setExcludeStarred(true);
  }

  const ActionIcon = getActionIcon(action);
  const canExecute = liveMode && inExtension ? true : selection.totalCount > 0;

  return (
    <div className="flex flex-col">
      {/* Sub-mode Switcher + Target Picker */}
      <section className="space-y-2.5 border-b border-border px-4 py-3">
        <div
          role="group"
          aria-label="Bulk cleanup filter mode"
          className="grid grid-cols-2 gap-1 rounded-md border border-border bg-secondary/60 p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              setSubMode("category");
            }}
            aria-pressed={subMode === "category"}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              subMode === "category"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>By Category</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              setSubMode("age");
            }}
            aria-pressed={subMode === "age"}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              subMode === "age"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>By Age</span>
          </button>
        </div>

        {subMode === "category" ? (
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Gmail category">
            {categorySummaries.map((entry) => {
              const active = selectedCategory === entry.category.id;
              return (
                <button
                  key={entry.category.id}
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    setSelectedCategory(entry.category.id);
                  }}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col items-start rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-[#0F766E]/50 bg-[#0F766E]/[0.07]"
                      : "border-border bg-card hover:bg-secondary/60"
                  )}
                >
                  <span
                    className={cn(
                      "text-[11px] font-semibold",
                      active ? "text-[#0F766E]" : "text-foreground"
                    )}
                  >
                    {entry.category.label}
                  </span>
                  <span className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                    {formatCount(entry.matchingCount)}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {formatSizeMb(entry.sizeMb)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Age presets">
              {agePresetSummaries.map((preset) => {
                const active = olderThanDays === preset.days;
                const label = preset.days === 365 ? "> 1y" : `> ${preset.days}d`;
                return (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => handleSelectAgePreset(preset.days)}
                    aria-pressed={active}
                    className={cn(
                      "flex flex-col items-center rounded-md border px-1.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-foreground/40 bg-foreground text-background"
                        : "border-border bg-card text-foreground hover:bg-secondary/60"
                    )}
                  >
                    <span className="text-[11px] font-semibold">{label}</span>
                    <span
                      className={cn(
                        "font-mono text-[10px] tabular-nums",
                        active ? "text-background/80" : "text-muted-foreground"
                      )}
                    >
                      {formatCount(preset.matchingCount)}
                    </span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleApplyCustomDays} className="flex items-center gap-1.5">
              <label htmlFor="ext-age-days" className="text-[11px] text-muted-foreground shrink-0">
                Older than
              </label>
              <input
                id="ext-age-days"
                type="text"
                inputMode="numeric"
                value={daysInput}
                onChange={(e) => {
                  setDaysInput(e.target.value);
                  if (daysError) setDaysError(null);
                }}
                aria-invalid={daysError !== null}
                className="h-7 w-16 rounded-md border border-border bg-card px-2 font-mono text-xs tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="text-[11px] text-muted-foreground">days</span>
              <Button type="submit" size="sm" variant="outline" className="ml-auto h-7 px-2.5">
                Apply
              </Button>
            </form>
            {daysError && (
              <p role="alert" className="text-[11px] text-[#991B1B]">
                {daysError}
              </p>
            )}
          </div>
        )}

        {/* Action Selector + Starred Guard */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1" role="group" aria-label="Cleanup action">
            {BULK_CLEAN_ACTIONS.map((item) => {
              const active = action === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    setAction(item.id);
                  }}
                  aria-pressed={active}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? item.destructive
                        ? "border-[#B91C1C]/40 bg-[#B91C1C]/10 text-[#991B1B]"
                        : "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {item.shortLabel === "Move to Trash" ? "Trash" : item.shortLabel}
                </button>
              );
            })}
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={excludeStarred}
              onChange={(e) => {
                setConfirming(false);
                setExcludeStarred(e.target.checked);
              }}
              className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
            />
            <span>Skip starred</span>
          </label>
        </div>
      </section>

      {/* Dry-Run KPI Strip + Query */}
      <section className="space-y-2 border-b border-border bg-secondary/40 px-4 py-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              {liveMode && inExtension ? "Preview slice" : "Matched emails"}
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground">
              {formatCount(selection.totalCount)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {formatSizeMb(selection.totalSizeMb)}
              {selection.starredProtectedCount > 0
                ? ` · ${formatCount(selection.starredProtectedCount)} starred safe`
                : ""}
            </p>
          </div>

          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">Gmail API batches</p>
            <p
              className={cn(
                "mt-0.5 font-mono text-base font-semibold tabular-nums",
                batchPlan.totalBatches > 0 ? "text-[#0F766E]" : "text-foreground"
              )}
            >
              {formatCount(batchPlan.totalBatches)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {batchPlan.totalBatches > 0
                ? `~${batchPlan.estimatedSeconds.toFixed(1)}s · 1,000/call`
                : "No matches in preview"}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
          <code className="truncate font-mono text-[11px] text-foreground" title={liveQuery}>
            {liveQuery}
          </code>
          <button
            type="button"
            onClick={handleResetSample}
            title="Reset preview data"
            aria-label="Reset preview data"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Matching Sample Headers */}
      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <span>Sample headers ({selection.matchingItems.length})</span>
          <span className="font-mono tabular-nums">
            {subMode === "category"
              ? getCategoryMeta(selectedCategory).label
              : `>${olderThanDays}d`}
          </span>
        </div>

        {selection.matchingItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-7 text-center">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-secondary">
              <Inbox className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-xs font-semibold text-foreground">
              No matching sample headers
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {liveMode && inExtension
                ? "Live Gmail will still run your query when confirmed."
                : "Switch action, adjust filters, or restore sample data."}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2.5"
              onClick={handleResetSample}
            >
              Restore sample
            </Button>
          </div>
        ) : (
          <ul
            className="max-h-[168px] divide-y divide-border overflow-y-auto"
            aria-label="Matching sample headers"
          >
            {selection.matchingItems.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2.5 px-4 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-medium text-foreground">
                      {item.senderName}
                    </p>
                    {item.starred && (
                      <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                        Starred
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {item.subject}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                    {formatCount(item.mailboxCount)}
                  </p>
                  <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {item.ageDays}d
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Error Banner */}
      <AnimatePresence>
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
            role="alert"
            className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-3 py-2 text-xs text-[#991B1B]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="rounded p-0.5 hover:bg-[#B91C1C]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Action Dock */}
      <footer className="space-y-2.5 border-t border-border bg-card px-4 py-3">
        {running ? (
          <div className="space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {actionMeta.shortLabel} · Batch{" "}
                <span className="font-mono tabular-nums">
                  {running.currentBatch}/{running.totalBatches}
                </span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {formatCount(running.processedMessages)} / {formatCount(running.totalMessages)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <motion.div
                className={cn("h-full", actionMeta.destructive ? "bg-[#B91C1C]" : "bg-primary")}
                initial={{ width: 0 }}
                animate={{
                  width: `${Math.min(
                    100,
                    Math.round((running.processedMessages / Math.max(1, running.totalMessages)) * 100)
                  )}%`,
                }}
                transition={{ duration: 0.12, ease: "easeOut" }}
              />
            </div>
            {!(liveMode && inExtension) && (
              <div className="flex justify-end">
                <Button type="button" size="sm" variant="ghost" onClick={cancelRunningPreview}>
                  Stop
                </Button>
              </div>
            )}
          </div>
        ) : confirming ? (
          <div className="space-y-2.5 rounded-md border border-border bg-secondary/50 p-2.5">
            <p className="text-xs leading-relaxed text-foreground">
              {liveMode && inExtension ? (
                <>
                  Run <code className="font-mono">{liveQuery}</code> ({actionMeta.label})?{" "}
                </>
              ) : (
                <>
                  Apply <span className="font-semibold">{actionMeta.label}</span> to{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(selection.totalCount)}
                  </span>{" "}
                  emails across{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(batchPlan.totalBatches)}
                  </span>{" "}
                  API calls?{" "}
                </>
              )}
              {action === "TRASH"
                ? "Moved to Trash (recoverable for 30 days in Gmail)."
                : action === "ARCHIVE"
                  ? "Removes Inbox label only; emails stay in All Mail."
                  : "Nothing is deleted."}
            </p>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleConfirmRun}
                className={
                  actionMeta.destructive
                    ? "bg-[#B91C1C] text-white hover:bg-[#991B1B]"
                    : undefined
                }
              >
                Confirm {actionMeta.shortLabel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {undoState && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#15803D]/30 bg-[#15803D]/10 px-2.5 py-1.5 text-xs text-[#166534]">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {undoState.actionLabel}:{" "}
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCount(undoState.affectedCount)}
                    </span>{" "}
                    in <span className="font-mono tabular-nums">{undoState.elapsedSec}s</span>
                  </span>
                </div>
                {!(liveMode && inExtension) && (
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="rounded font-medium underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Undo
                  </button>
                )}
              </div>
            )}

            <Button
              type="button"
              className={cn(
                "w-full",
                actionMeta.destructive && canExecute
                  ? "bg-[#B91C1C] text-white hover:bg-[#991B1B]"
                  : undefined
              )}
              disabled={!canExecute}
              onClick={() => setConfirming(true)}
            >
              <ActionIcon className="h-4 w-4" />
              {liveMode && inExtension
                ? `Run ${actionMeta.shortLabel} on Gmail`
                : selection.totalCount > 0
                  ? `${actionMeta.shortLabel} (${formatCount(selection.totalCount)})`
                  : "No matching emails"}
            </Button>
          </div>
        )}

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
          <span>Reads headers and IDs only. Email bodies stay in Gmail.</span>
        </div>
      </footer>
    </div>
  );
}

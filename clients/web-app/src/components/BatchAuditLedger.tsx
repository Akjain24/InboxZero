import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Download,
  History,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Square,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  INITIAL_BATCH_RUNS,
  type BatchActionKind,
  type BatchAuditRun,
} from "@/data/sampleBatchRuns";
import {
  ACTION_LABELS,
  buildAuditExportJson,
  calculateExecutionTelemetry,
  filterBatchRuns,
  formatCount,
  formatDurationMs,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  MAX_RATE_LIMIT_RETRIES,
  summarizeAuditRuns,
  type AuditOutcomeFilter,
} from "@/lib/batchAuditPlan";
import { cn } from "@/lib/utils";

const FILTER_OPTIONS: Array<{ value: AuditOutcomeFilter; label: string }> = [
  { value: "all", label: "All runs" },
  { value: "reversible", label: "Reversible" },
  { value: "permanent", label: "Permanent" },
  { value: "rate-limited", label: "429 retried" },
];

const COUNT_PRESETS = [1000, 10000, 30000, 100000];
const PAUSE_PRESETS = [0, 150, 300, 500];
const SIM_ACTIONS: Array<{ value: BatchActionKind; label: string; reversible: boolean }> = [
  { value: "MARK_READ", label: "Mark Read", reversible: true },
  { value: "ARCHIVE", label: "Archive", reversible: true },
  { value: "PERMANENT_DELETE", label: "Permanent Delete", reversible: false },
];

interface RunningSimulation {
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
  actionKind: BatchActionKind;
  reversible: boolean;
  pauseMs: number;
  retries429: number;
}

export function BatchAuditLedger() {
  const [runs, setRuns] = useState<BatchAuditRun[]>(INITIAL_BATCH_RUNS);
  const [filter, setFilter] = useState<AuditOutcomeFilter>("all");
  const [search, setSearch] = useState("");
  const [focusedId, setFocusedId] = useState<string>(INITIAL_BATCH_RUNS[0].id);

  // Batch & Rate-Limit Simulator controls
  const [countInput, setCountInput] = useState("15000");
  const [simAction, setSimAction] = useState<BatchActionKind>("MARK_READ");
  const [pauseMs, setPauseMs] = useState<number>(300);
  const [simulated429Hits, setSimulated429Hits] = useState<number>(1);
  const [runningSim, setRunningSim] = useState<RunningSimulation | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const parsedTargetCount = useMemo(() => {
    const trimmed = countInput.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value) || value < 1 || value > 500000) return null;
    return value;
  }, [countInput]);

  const simTelemetry = useMemo(
    () =>
      calculateExecutionTelemetry(
        parsedTargetCount ?? 0,
        pauseMs,
        simulated429Hits
      ),
    [parsedTargetCount, pauseMs, simulated429Hits]
  );

  const summary = useMemo(() => summarizeAuditRuns(runs), [runs]);

  const visibleRuns = useMemo(
    () => filterBatchRuns(runs, filter, search),
    [runs, filter, search]
  );

  const activeRun =
    visibleRuns.find((r) => r.id === focusedId) ?? visibleRuns[0] ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (event.key === "/" && !inInput) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (inInput) {
        if (event.key === "Escape") {
          setSearch("");
          searchInputRef.current?.blur();
        }
        return;
      }

      if (visibleRuns.length === 0) return;

      const currentIndex = visibleRuns.findIndex((r) => r.id === activeRun?.id);
      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = Math.min(visibleRuns.length - 1, Math.max(0, currentIndex + 1));
        setFocusedId(visibleRuns[nextIndex].id);
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        const prevIndex = Math.max(0, currentIndex - 1);
        setFocusedId(visibleRuns[prevIndex].id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleRuns, activeRun]);

  function stopSimulation() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunningSim(null);
  }

  function handleRunSimulation() {
    if (runningSim !== null) return;
    setSimError(null);

    if (parsedTargetCount === null) {
      setSimError("Enter a whole number between 1 and 500,000 messages.");
      return;
    }

    if (simTelemetry.exceedsRetryCap) {
      setSimError(
        `Stopped after ${MAX_RATE_LIMIT_RETRIES} HTTP 429 retries, matching BatchExecutionService.`
      );
      return;
    }

    const actionMeta =
      SIM_ACTIONS.find((a) => a.value === simAction) ?? SIM_ACTIONS[0];
    const total = parsedTargetCount;
    const totalBatches = simTelemetry.batchCalls;

    let batch = 1;
    let processed = 0;

    setRunningSim({
      totalMessages: total,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches,
      actionKind: actionMeta.value,
      reversible: actionMeta.reversible,
      pauseMs,
      retries429: simTelemetry.retriesApplied,
    });

    const tick = () => {
      const chunk = Math.min(MAX_BATCH_SIZE, total - processed);
      processed += chunk;

      setRunningSim({
        totalMessages: total,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches,
        actionKind: actionMeta.value,
        reversible: actionMeta.reversible,
        pauseMs,
        retries429: simTelemetry.retriesApplied,
      });

      if (batch >= totalBatches) {
        const nextRun: BatchAuditRun = {
          id: `run-sim-${Date.now()}`,
          executedAtIso: new Date().toISOString(),
          feature:
            actionMeta.value === "PERMANENT_DELETE"
              ? "TrashSpamService"
              : "BatchExecutionService",
          query:
            actionMeta.value === "PERMANENT_DELETE"
              ? "in:trash OR in:spam"
              : "is:unread -is:starred",
          actionKind: actionMeta.value,
          reversible: actionMeta.reversible,
          matchedCount: total,
          processedCount: total,
          pauseMs,
          retries429: simTelemetry.retriesApplied,
          elapsedMs: simTelemetry.estimatedTotalMs,
        };

        setRuns((prev) => [nextRun, ...prev]);
        setFilter("all");
        setSearch("");
        setFocusedId(nextRun.id);
        setRunningSim(null);
        timerRef.current = null;
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(tick, 90);
    };

    timerRef.current = window.setTimeout(tick, 90);
  }

  function handleResetSample() {
    stopSimulation();
    setSimError(null);
    setRuns(INITIAL_BATCH_RUNS);
    setFilter("all");
    setSearch("");
    setFocusedId(INITIAL_BATCH_RUNS[0].id);
  }

  function handleExportJson() {
    const json = buildAuditExportJson(runs);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "inboxzero-batch-audit.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyQuery(run: BatchAuditRun) {
    try {
      await navigator.clipboard.writeText(run.query);
      setCopiedId(run.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard API unavailable in restricted contexts; ignore silently.
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Emails processed"
          value={formatCount(summary.totalProcessed)}
          subtext={`${summary.totalRuns} recorded runs`}
          accent
        />
        <KpiCard
          label="Gmail API calls"
          value={formatCount(summary.totalApiCalls)}
          subtext="list (500/pg) + batch (1,000/call)"
        />
        <KpiCard
          label="Reversible runs"
          value={`${summary.reversibleCount} / ${summary.totalRuns}`}
          subtext={`${summary.permanentCount} permanent purge`}
        />
        <KpiCard
          label="429 retries handled"
          value={formatCount(summary.totalRetries429)}
          subtext={`Total runtime ${formatDurationMs(summary.totalElapsedMs)}`}
        />
      </div>

      {/* Batch Execution & Rate-Limit Planner */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Batch &amp; Rate-Limit Simulator
            </h2>
            <p className="text-xs text-muted-foreground">
              Models <code className="font-mono text-foreground">BatchExecutionService</code>:{" "}
              <span className="font-mono tabular-nums">{MAX_PAGE_SIZE}</span> IDs/page,{" "}
              <span className="font-mono tabular-nums">{formatCount(MAX_BATCH_SIZE)}</span> IDs/batch,
              and up to <span className="font-mono tabular-nums">{MAX_RATE_LIMIT_RETRIES}</span>{" "}
              exponential backoff retries on HTTP 429.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {runningSim ? (
              <Button type="button" size="sm" variant="outline" onClick={stopSimulation}>
                <Square className="h-3.5 w-3.5" />
                Stop
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={handleRunSimulation}>
                <Play className="h-3.5 w-3.5" />
                Simulate Batch Run
              </Button>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Controls */}
          <div className="space-y-3 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="batch-sim-count"
                  className="text-xs font-medium text-foreground"
                >
                  Target messages
                </label>
                <input
                  id="batch-sim-count"
                  type="text"
                  inputMode="numeric"
                  value={countInput}
                  disabled={runningSim !== null}
                  onChange={(e) => {
                    setSimError(null);
                    setCountInput(e.target.value);
                  }}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {COUNT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={runningSim !== null}
                      onClick={() => {
                        setSimError(null);
                        setCountInput(String(preset));
                      }}
                      className={cn(
                        "rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                        parsedTargetCount === preset
                          ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      {formatCount(preset)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-foreground">Operation</span>
                <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Simulated operation">
                  {SIM_ACTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={runningSim !== null}
                      onClick={() => {
                        setSimError(null);
                        setSimAction(opt.value);
                      }}
                      className={cn(
                        "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                        simAction === opt.value
                          ? opt.reversible
                            ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                            : "border-[#B91C1C]/40 bg-[#B91C1C]/10 text-[#991B1B]"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Pause:</span>
                <div className="flex gap-1" role="group" aria-label="Inter-batch pause">
                  {PAUSE_PRESETS.map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      disabled={runningSim !== null}
                      onClick={() => {
                        setSimError(null);
                        setPauseMs(ms);
                      }}
                      className={cn(
                        "rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                        pauseMs === ms
                          ? "border-foreground/30 bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      {ms}ms
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Simulated 429s:</span>
                <div className="flex gap-1" role="group" aria-label="Simulated HTTP 429 rate-limit hits">
                  {[0, 1, 2, 3, 4].map((hits) => (
                    <button
                      key={hits}
                      type="button"
                      disabled={runningSim !== null}
                      onClick={() => {
                        setSimError(null);
                        setSimulated429Hits(hits);
                      }}
                      className={cn(
                        "rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                        simulated429Hits === hits
                          ? hits > MAX_RATE_LIMIT_RETRIES
                            ? "border-[#B91C1C]/40 bg-[#B91C1C]/10 text-[#991B1B]"
                            : "border-foreground/30 bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      {hits}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Live Telemetry Readout */}
          <div className="rounded-md border border-border bg-secondary/40 p-3 lg:col-span-5">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <p className="text-muted-foreground">List pages (500/pg)</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatCount(simTelemetry.listPages)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Batch calls (1,000/call)</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#0F766E]">
                  {formatCount(simTelemetry.batchCalls)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Inter-batch pauses</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatDurationMs(simTelemetry.interBatchPauseMs)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Estimated total</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatDurationMs(simTelemetry.estimatedTotalMs)}
                </p>
              </div>
            </div>

            <div className="mt-2.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
              {simTelemetry.backoffScheduleMs.length > 0 ? (
                <span>
                  429 backoff schedule:{" "}
                  <span className="font-mono text-foreground">
                    {simTelemetry.backoffScheduleMs.map((ms) => `${ms}ms`).join(" → ")}
                  </span>
                </span>
              ) : (
                <span>No 429 backoff delays in this plan.</span>
              )}
            </div>
          </div>
        </div>

        {/* Simulation Error or Progress Bar */}
        <AnimatePresence>
          {simError && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-3 py-2 text-xs text-[#991B1B]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{simError}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {runningSim && (
          <div className="mt-3 space-y-1.5 rounded-md border border-border bg-secondary/40 p-3" aria-live="polite">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                Running {ACTION_LABELS[runningSim.actionKind]} · Batch{" "}
                <span className="font-mono tabular-nums">
                  {runningSim.currentBatch}/{runningSim.totalBatches}
                </span>
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {formatCount(runningSim.processedMessages)} / {formatCount(runningSim.totalMessages)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <motion.div
                className="h-full bg-primary"
                initial={{ width: 0 }}
                animate={{
                  width: `${Math.min(
                    100,
                    Math.round((runningSim.processedMessages / runningSim.totalMessages) * 100)
                  )}%`,
                }}
                transition={{ duration: 0.08, ease: "easeOut" }}
              />
            </div>
          </div>
        )}
      </Card>

      {/* Toolbar for Run Ledger */}
      <Card className="p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter feature, query, or action..."
              aria-label="Filter cleanup runs"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Outcome filter">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    filter === opt.value
                      ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportJson}
                disabled={runs.length === 0}
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </Button>
              <button
                type="button"
                onClick={handleResetSample}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Master-Detail Run Ledger */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-4 py-2.5 text-xs">
            <span className="font-medium text-foreground">
              Cleanup Run Ledger ({visibleRuns.length})
            </span>
            <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
              J / K inspect
            </span>
          </div>

          {visibleRuns.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <History className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No runs match these filters
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Clear the search box or switch back to All runs to inspect previous cleanups.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-4"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                }}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border" role="listbox" aria-label="Batch audit runs">
              {visibleRuns.map((run) => {
                const isFocused = activeRun?.id === run.id;
                const telemetry = calculateExecutionTelemetry(
                  run.processedCount,
                  run.pauseMs,
                  run.retries429
                );

                return (
                  <li
                    key={run.id}
                    onClick={() => setFocusedId(run.id)}
                    className={cn(
                      "relative flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors",
                      isFocused ? "bg-[#0F766E]/[0.05]" : "hover:bg-secondary/60"
                    )}
                  >
                    {isFocused && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-0.5 bg-[#0F766E]"
                      />
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {run.feature}
                        </span>
                        <Badge variant={run.reversible ? "success" : "error"}>
                          {ACTION_LABELS[run.actionKind]}
                        </Badge>
                        {run.retries429 > 0 && (
                          <Badge variant="warning">
                            <span className="font-mono tabular-nums">{run.retries429}</span>× 429
                          </Badge>
                        )}
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {run.query}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {formatCount(run.processedCount)}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {telemetry.batchCalls} {telemetry.batchCalls === 1 ? "batch" : "batches"} ·{" "}
                        {formatDurationMs(run.elapsedMs)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          {activeRun ? (
            <RunInspector
              run={activeRun}
              copied={copiedId === activeRun.id}
              onCopyQuery={() => handleCopyQuery(activeRun)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <Activity className="h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium text-foreground">No run selected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a run on the left to inspect its CleanResult metrics and query.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Scope Transparency Footer */}
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
          <span>
            Audit records store query metadata and <code className="font-mono text-foreground">CleanResult</code>{" "}
            counts only (<code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>).
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">No message bodies logged</span>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtext,
  accent,
}: {
  label: string;
  value: string;
  subtext: string;
  accent?: boolean;
}) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-2xl font-semibold tabular-nums tracking-tight",
          accent ? "text-[#0F766E]" : "text-foreground"
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{subtext}</p>
    </Card>
  );
}

function RunInspector({
  run,
  copied,
  onCopyQuery,
}: {
  run: BatchAuditRun;
  copied: boolean;
  onCopyQuery: () => void;
}) {
  const telemetry = calculateExecutionTelemetry(
    run.processedCount,
    run.pauseMs,
    run.retries429
  );
  const formattedDate = new Date(run.executedAtIso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <p className="font-mono text-[11px] text-muted-foreground">{formattedDate}</p>
          <h3 className="text-base font-semibold text-foreground">{run.feature}</h3>
        </div>
        <Badge variant={run.reversible ? "success" : "error"}>
          {run.reversible ? "Reversible" : "Permanent"}
        </Badge>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Executed Gmail query</span>
          <button
            type="button"
            onClick={onCopyQuery}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#15803D]" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
        </div>
        <code className="mt-1.5 block break-all rounded-md border border-border bg-secondary/50 px-3 py-2 font-mono text-xs text-foreground">
          {run.query}
        </code>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-md border border-border bg-secondary/30 p-3">
          <p className="text-[11px] text-muted-foreground">matchedCount</p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground">
            {formatCount(run.matchedCount)}
          </p>
        </div>
        <div className="rounded-md border border-border bg-secondary/30 p-3">
          <p className="text-[11px] text-muted-foreground">processedCount</p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F766E]">
            {formatCount(run.processedCount)}
          </p>
        </div>
        <div className="rounded-md border border-border bg-secondary/30 p-3">
          <p className="text-[11px] text-muted-foreground">List + Batch calls</p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
            {formatCount(telemetry.listPages)} + {formatCount(telemetry.batchCalls)}
          </p>
        </div>
        <div className="rounded-md border border-border bg-secondary/30 p-3">
          <p className="text-[11px] text-muted-foreground">elapsedMs</p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
            {formatCount(run.elapsedMs)} ms ({formatDurationMs(run.elapsedMs)})
          </p>
        </div>
      </div>

      <div className="rounded-md border border-border bg-card px-3 py-2.5 text-xs text-muted-foreground">
        {run.reversible ? (
          <span>
            Label-only update (<span className="font-mono text-foreground">{ACTION_LABELS[run.actionKind]}</span>).
            Messages remain recoverable in Gmail.
          </span>
        ) : (
          <span className="text-[#991B1B]">
            Permanent delete (<span className="font-mono">batchDelete</span>). Messages cannot be recovered after execution.
          </span>
        )}
      </div>
    </div>
  );
}

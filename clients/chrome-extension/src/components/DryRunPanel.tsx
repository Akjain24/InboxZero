import { useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Eye,
  Inbox,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SAMPLE_DRY_RUN_RECORDS } from "@/data/sampleDryRun";
import { formatCount } from "@/lib/batchPlan";
import {
  DEFAULT_DRY_RUN_QUERY,
  DEFAULT_SAMPLE_LIMIT,
  DRY_RUN_PRESETS,
  evaluateSampleDryRun,
  normalizeDryRunQuery,
  summarizeDryRunPlan,
  type DryRunResult,
} from "@/lib/dryRunPlan";
import { runLiveDryRun } from "@/lib/extensionBridge";
import { cn } from "@/lib/utils";

interface DryRunPanelProps {
  inExtension: boolean;
  liveMode: boolean;
}

export function DryRunPanel({ inExtension, liveMode }: DryRunPanelProps) {
  const [queryInput, setQueryInput] = useState(DEFAULT_DRY_RUN_QUERY);
  const [result, setResult] = useState<DryRunResult>(() =>
    evaluateSampleDryRun(DEFAULT_DRY_RUN_QUERY, SAMPLE_DRY_RUN_RECORDS, DEFAULT_SAMPLE_LIMIT)
  );
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasLiveResult, setHasLiveResult] = useState(false);

  const isLiveSession = inExtension && liveMode;
  const plan = useMemo(
    () => summarizeDryRunPlan(result.matchedCount),
    [result.matchedCount]
  );

  async function executeDryRun(rawQuery: string) {
    const clean = normalizeDryRunQuery(rawQuery);
    if (!clean) {
      setErrorMessage("Enter a Gmail search query before running a dry-run.");
      return;
    }

    setErrorMessage(null);

    if (isLiveSession) {
      setLoading(true);
      try {
        const liveResult = await runLiveDryRun(clean, DEFAULT_SAMPLE_LIMIT);
        setResult(liveResult);
        setHasLiveResult(true);
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : "Unable to preview Gmail messages."
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    const preview = evaluateSampleDryRun(
      clean,
      SAMPLE_DRY_RUN_RECORDS,
      DEFAULT_SAMPLE_LIMIT
    );
    setResult(preview);
    setHasLiveResult(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeDryRun(queryInput);
  }

  function handlePresetClick(presetQuery: string) {
    setQueryInput(presetQuery);
    void executeDryRun(presetQuery);
  }

  function handleReset() {
    setQueryInput(DEFAULT_DRY_RUN_QUERY);
    setErrorMessage(null);
    setHasLiveResult(false);
    if (!isLiveSession) {
      setResult(
        evaluateSampleDryRun(
          DEFAULT_DRY_RUN_QUERY,
          SAMPLE_DRY_RUN_RECORDS,
          DEFAULT_SAMPLE_LIMIT
        )
      );
    }
  }

  return (
    <div className="flex flex-col">
      {/* Query Input & Presets */}
      <section className="space-y-2.5 border-b border-border px-4 py-3">
        <form onSubmit={handleSubmit} className="space-y-2">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => {
                  setQueryInput(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="e.g. is:unread older_than:90d"
                aria-label="Gmail search query"
                disabled={loading}
                className="h-8 w-full rounded-md border border-border bg-card pl-8 pr-7 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              />
              {queryInput.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput("");
                    setErrorMessage(null);
                  }}
                  disabled={loading}
                  aria-label="Clear query"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <Button type="submit" size="sm" disabled={loading} className="shrink-0">
              <Eye className="h-3.5 w-3.5" />
              <span>{loading ? "Scanning..." : "Run Dry-Run"}</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Preset queries">
            {DRY_RUN_PRESETS.map((preset) => {
              const active = normalizeDryRunQuery(queryInput) === preset.query;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading}
                  onClick={() => handlePresetClick(preset.query)}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    active
                      ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </form>
      </section>

      {/* Dry-Run KPI Strip */}
      <section className="space-y-2 border-b border-border bg-secondary/40 px-4 py-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Matched messages
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCount(result.matchedCount)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-[#0F766E]">
              0 modified · Read-only
            </p>
          </div>

          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Execution estimate
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCount(plan.totalBatches)}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                {plan.totalBatches === 1 ? "batch" : "batches"}
              </span>
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {plan.listPages > 0
                ? `${formatCount(plan.listPages)} list pages · ~${plan.estimatedSeconds.toFixed(1)}s`
                : "No API calls needed"}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Badge variant={isLiveSession && hasLiveResult ? "accent" : "neutral"} className="shrink-0 px-1.5 py-0 text-[10px]">
              {isLiveSession && hasLiveResult ? "Live" : "Preview"}
            </Badge>
            <code className="truncate font-mono text-[11px] text-foreground" title={result.query}>
              {result.query}
            </code>
          </div>
          <button
            type="button"
            onClick={handleReset}
            disabled={loading}
            title="Reset to default query"
            aria-label="Reset to default query"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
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
              className="rounded p-0.5 hover:bg-[#B91C1C]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sample Header Previews */}
      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">
            Header samples (up to {DEFAULT_SAMPLE_LIMIT})
          </span>
          <span className="font-mono tabular-nums">
            {(result.elapsedMs / 1000).toFixed(2)}s
          </span>
        </div>

        {loading ? (
          <div className="space-y-2 px-4 py-5" aria-live="polite">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Listing matching IDs and headers...</span>
              <span className="font-mono text-[11px]">format=metadata</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <motion.div
                className="h-full w-1/2 bg-primary"
                animate={{ x: ["-100%", "200%"] }}
                transition={{ repeat: Infinity, duration: 1.1, ease: "linear" }}
              />
            </div>
          </div>
        ) : result.samples.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-9 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <Inbox className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">
              No messages matched
            </p>
            <p className="mt-1 max-w-[280px] text-[11px] text-muted-foreground">
              Query <code className="font-mono text-foreground">{result.query}</code> returned 0 items.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={handleReset}
            >
              Reset to is:unread
            </Button>
          </div>
        ) : (
          <ul
            className="max-h-[252px] divide-y divide-border overflow-y-auto"
            aria-label="Sample message headers"
          >
            {result.samples.map((sample) => (
              <li key={sample.id} className="space-y-1 px-4 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-xs font-medium text-foreground">
                    {sample.subject}
                  </p>
                  {sample.date && (
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                      {sample.date}
                    </span>
                  )}
                </div>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {sample.from}
                </p>
                {sample.snippet && (
                  <p className="line-clamp-1 text-[11px] text-muted-foreground">
                    {sample.snippet}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Read-Only Trust Footer */}
      <footer className="border-t border-border bg-card px-4 py-3">
        {isLiveSession && !hasLiveResult && (
          <p className="mb-2 text-[11px] text-[#0F766E]">
            Live Gmail mode is active. Click Run Dry-Run to query your mailbox without changing any labels.
          </p>
        )}
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
          <span>Reads IDs, From, Subject, and Date headers only. Nothing is modified.</span>
        </div>
      </footer>
    </div>
  );
}

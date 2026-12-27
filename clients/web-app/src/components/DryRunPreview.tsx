import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  Inbox,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SAMPLE_DRY_RUN_RECORDS } from "@/data/sampleDryRun";
import { formatCount, GMAIL_MODIFY_SCOPE } from "@/lib/batchPlan";
import {
  DEFAULT_DRY_RUN_QUERY,
  DEFAULT_SAMPLE_LIMIT,
  DRY_RUN_PRESETS,
  evaluateDryRun,
  normalizeDryRunQuery,
  parseQueryOperators,
  PREVIEW_HEADERS,
  summarizeDryRunPlan,
  type DryRunResult,
} from "@/lib/dryRunPlan";
import { cn } from "@/lib/utils";

const SAMPLE_LIMIT_OPTIONS = [0, 5, 10, 20] as const;

export function DryRunPreview() {
  const [queryInput, setQueryInput] = useState<string>(DEFAULT_DRY_RUN_QUERY);
  const [sampleLimit, setSampleLimit] = useState<number>(DEFAULT_SAMPLE_LIMIT);
  const [result, setResult] = useState<DryRunResult>(() =>
    evaluateDryRun(DEFAULT_DRY_RUN_QUERY, SAMPLE_DRY_RUN_RECORDS, DEFAULT_SAMPLE_LIMIT)
  );
  const [focusedId, setFocusedId] = useState<string>(() => result.samples[0]?.id ?? "");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const queryInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const plan = useMemo(
    () => summarizeDryRunPlan(result.matchedCount),
    [result.matchedCount]
  );

  const operators = useMemo(
    () => parseQueryOperators(result.query),
    [result.query]
  );

  const activeSample =
    result.samples.find((s) => s.id === focusedId) ?? result.samples[0] ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (event.key === "/" && !inInput) {
        event.preventDefault();
        queryInputRef.current?.focus();
        return;
      }

      if (inInput || result.samples.length === 0) return;

      const currentIdx = result.samples.findIndex((s) => s.id === activeSample?.id);
      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextIdx = Math.min(result.samples.length - 1, Math.max(0, currentIdx + 1));
        setFocusedId(result.samples[nextIdx].id);
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        const prevIdx = Math.max(0, currentIdx - 1);
        setFocusedId(result.samples[prevIdx].id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [result.samples, activeSample]);

  function runPreview(rawQuery: string, limit: number) {
    const clean = normalizeDryRunQuery(rawQuery);
    if (!clean) {
      setErrorMessage("Enter a Gmail search query before running a dry-run.");
      return;
    }

    setErrorMessage(null);
    const next = evaluateDryRun(clean, SAMPLE_DRY_RUN_RECORDS, limit);
    setResult(next);
    setFocusedId(next.samples[0]?.id ?? "");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runPreview(queryInput, sampleLimit);
  }

  function handleSelectPreset(query: string) {
    setQueryInput(query);
    runPreview(query, sampleLimit);
  }

  function handleSampleLimitChange(limit: number) {
    setSampleLimit(limit);
    const targetQuery = normalizeDryRunQuery(queryInput) || result.query;
    runPreview(targetQuery, limit);
  }

  function handleReset() {
    setQueryInput(DEFAULT_DRY_RUN_QUERY);
    setSampleLimit(DEFAULT_SAMPLE_LIMIT);
    runPreview(DEFAULT_DRY_RUN_QUERY, DEFAULT_SAMPLE_LIMIT);
  }

  async function handleCopyQuery() {
    try {
      await navigator.clipboard.writeText(result.query);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Matched emails"
          value={plan.formattedCount}
          subtext={`Elapsed ${(result.elapsedMs / 1000).toFixed(2)}s`}
          accent={result.matchedCount > 0}
        />
        <KpiCard
          label="Sample headers"
          value={`${result.samples.length} / ${sampleLimit}`}
          subtext={PREVIEW_HEADERS.join(" · ")}
        />
        <KpiCard
          label="API plan if run"
          value={formatCount(plan.totalBatches)}
          subtext={
            plan.totalBatches > 0
              ? `${formatCount(plan.listPages)} list pages · ~${plan.estimatedSeconds.toFixed(1)}s`
              : "0 batchModify calls"
          }
        />
        <KpiCard
          label="Emails modified"
          value="0"
          subtext="Read-only dry-run"
        />
      </div>

      {/* Query Bar & Presets */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Dry-Run Query Preview
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Test any Gmail search query against header metadata before running bulk label edits.
            </p>
          </div>
          <Badge variant="accent">
            <Eye className="h-3 w-3" />
            Read-only · 0 mutations
          </Badge>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={queryInputRef}
              type="text"
              value={queryInput}
              onChange={(e) => {
                setQueryInput(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="e.g. is:unread category:promotions -is:starred"
              aria-label="Gmail search query"
              className="h-10 w-full rounded-md border border-border bg-background pl-9 pr-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" className="h-10 px-4">
              Run Dry-Run
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              onClick={handleCopyQuery}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-10"
              onClick={handleReset}
              aria-label="Reset query to default"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          </div>
        </form>

        <AnimatePresence>
          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-3 py-2 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{errorMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Presets & Sample Limit */}
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Query presets">
            <span className="mr-1 text-xs font-medium text-muted-foreground">Presets:</span>
            {DRY_RUN_PRESETS.map((preset) => {
              const active = result.query === preset.query;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => handleSelectPreset(preset.query)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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

          <div className="flex items-center gap-1.5" role="group" aria-label="Sample header limit">
            <span className="mr-1 text-xs font-medium text-muted-foreground">Samples:</span>
            {SAMPLE_LIMIT_OPTIONS.map((limit) => {
              const active = sampleLimit === limit;
              return (
                <button
                  key={limit}
                  type="button"
                  onClick={() => handleSampleLimitChange(limit)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-foreground/30 bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {limit === 0 ? "0 (count)" : limit}
                </button>
              );
            })}
          </div>
        </div>

        {/* Parsed Query Operators */}
        {operators.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-secondary/40 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              Parsed operators:
            </span>
            {operators.map((op, index) => (
              <span
                key={`${op.raw}-${index}`}
                className={cn(
                  "rounded border px-2 py-0.5 font-mono text-[11px]",
                  op.kind === "exclusion" &&
                    "border-[#15803D]/30 bg-[#15803D]/10 text-[#15803D]",
                  op.kind === "scope" &&
                    "border-[#0F766E]/30 bg-[#0F766E]/10 text-[#0F766E]",
                  op.kind === "connector" &&
                    "border-border bg-card font-semibold text-foreground",
                  op.kind === "filter" &&
                    "border-border bg-card text-foreground"
                )}
              >
                {op.raw}
              </span>
            ))}
          </div>
        )}
      </Card>

      {/* Split-Pane Sample Headers & Selected Header Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-5 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Matched Sample Headers
              </h3>
              <p className="text-xs text-muted-foreground">
                Showing {result.samples.length} of {plan.formattedCount} matched messages · Press J / K to step
              </p>
            </div>
            <Badge variant={result.matchedCount > 0 ? "accent" : "neutral"}>
              <span className="font-mono tabular-nums">{plan.formattedCount}</span> matched
            </Badge>
          </div>

          {result.samples.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <Inbox className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                {sampleLimit === 0 && result.matchedCount > 0
                  ? `Count-only dry-run: ${plan.formattedCount} matches`
                  : "No messages matched this query"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                {sampleLimit === 0 && result.matchedCount > 0
                  ? "Sample limit is set to 0, so DryRunService skipped metadata header fetches."
                  : "Broaden your search operators or restore the default is:unread query."}
              </p>
              <div className="mt-4 flex items-center gap-2">
                {sampleLimit === 0 && result.matchedCount > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleSampleLimitChange(5)}
                  >
                    Load 5 sample headers
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                    Reset to is:unread
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Dry-run sample headers">
              {result.samples.map((sample) => {
                const isActive = activeSample?.id === sample.id;
                return (
                  <li key={sample.id}>
                    <button
                      type="button"
                      onClick={() => setFocusedId(sample.id)}
                      className={cn(
                        "flex w-full items-start justify-between gap-4 px-5 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        isActive ? "bg-[#0F766E]/[0.06]" : "hover:bg-secondary/50"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {sample.from}
                          </span>
                          {sample.unread && (
                            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                              Unread
                            </Badge>
                          )}
                          {sample.starred && (
                            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                              <Star className="h-2.5 w-2.5" />
                              Starred
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs font-medium text-foreground">
                          {sample.subject}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {sample.snippet}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {sample.date}
                        </p>
                        <p className="mt-1 font-mono text-[11px] tabular-nums text-foreground">
                          ~{formatCount(sample.matchWeight)} similar
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right: Header Inspector & DryRunService Safety Summary */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="p-5">
            <h3 className="text-sm font-semibold text-foreground">
              EmailPreview Metadata
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Exact fields returned by <code className="font-mono text-foreground">DryRunService</code>
            </p>

            {activeSample ? (
              <motion.div
                key={activeSample.id}
                initial={{ opacity: 0.6, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
                className="mt-4 space-y-3"
              >
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-md border border-border bg-secondary/40 px-3 py-2">
                    <span className="block text-[11px] text-muted-foreground">Message ID</span>
                    <span className="font-mono text-foreground">{activeSample.id}</span>
                  </div>
                  <div className="rounded-md border border-border bg-secondary/40 px-3 py-2">
                    <span className="block text-[11px] text-muted-foreground">Folder · Category</span>
                    <span className="font-mono text-foreground">
                      {activeSample.folder} · {activeSample.category}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 rounded-md border border-border bg-background p-3.5 text-xs">
                  <div>
                    <span className="font-mono text-[11px] text-muted-foreground">From:</span>
                    <p className="mt-0.5 break-all font-medium text-foreground">
                      {activeSample.from}
                    </p>
                  </div>
                  <div>
                    <span className="font-mono text-[11px] text-muted-foreground">Subject:</span>
                    <p className="mt-0.5 font-medium text-foreground">{activeSample.subject}</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      Date: {activeSample.date}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {activeSample.ageDays}d old · {activeSample.sizeMb.toFixed(1)} MB
                    </span>
                  </div>
                </div>

                <div className="rounded-md border border-border bg-secondary/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                  <span className="block font-mono text-[11px] text-foreground">Snippet</span>
                  <p className="mt-1 leading-relaxed">{activeSample.snippet}</p>
                </div>
              </motion.div>
            ) : (
              <div className="mt-4 rounded-md border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
                Select a matched message header on the left to inspect its metadata record.
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-foreground">Header-only inspection guarantee</p>
                <p className="leading-relaxed text-muted-foreground">
                  Dry-run fetches <code className="font-mono text-foreground">format=metadata</code>{" "}
                  with <code className="font-mono text-foreground">metadataHeaders=From,Subject,Date</code>.
                  Message bodies and attachments are never downloaded, and zero labels are changed.
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Scope: {GMAIL_MODIFY_SCOPE}
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  subtext: string;
  accent?: boolean;
}

function KpiCard({ label, value, subtext, accent = false }: KpiCardProps) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-2xl font-semibold tracking-tight tabular-nums",
          accent ? "text-[#0F766E]" : "text-foreground"
        )}
      >
        {value}
      </p>
      <p className="mt-1 truncate font-mono text-xs tabular-nums text-muted-foreground">
        {subtext}
      </p>
    </Card>
  );
}

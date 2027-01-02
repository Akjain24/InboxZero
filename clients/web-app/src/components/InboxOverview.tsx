import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  HardDrive,
  Inbox,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { calculateBatchPlan, GMAIL_MODIFY_SCOPE, MAX_BATCH_SIZE } from "@/lib/batchPlan";
import {
  buildOverviewSnapshot,
  formatCount,
  formatStorageMb,
  simulateCleanupSelection,
  type CleanerTabId,
} from "@/lib/overviewPlan";
import { cn } from "@/lib/utils";

interface InboxOverviewProps {
  onOpenTab: (tab: CleanerTabId) => void;
}

const DEFAULT_SELECTED: CleanerTabId[] = ["trash-spam", "attachments", "categories"];

export function InboxOverview({ onOpenTab }: InboxOverviewProps) {
  const snapshot = useMemo(() => buildOverviewSnapshot(), []);
  const [selectedIds, setSelectedIds] = useState<Set<CleanerTabId>>(
    () => new Set(DEFAULT_SELECTED)
  );
  const [copiedQueries, setCopiedQueries] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const simulation = useMemo(
    () =>
      simulateCleanupSelection(
        snapshot.buckets,
        selectedIds,
        snapshot.storageUsedGb,
        snapshot.quotaGb
      ),
    [snapshot, selectedIds]
  );

  const selectableIds = useMemo(
    () => snapshot.buckets.filter((b) => b.selectable).map((b) => b.id),
    [snapshot.buckets]
  );

  const reclaimableIds = useMemo(
    () => snapshot.buckets.filter((b) => b.selectable && b.reclaimsStorage).map((b) => b.id),
    [snapshot.buckets]
  );

  function toggleBucket(id: CleanerTabId) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function selectReclaimable() {
    setSelectedIds(new Set(reclaimableIds));
  }

  function selectAllCleaners() {
    setSelectedIds(new Set(selectableIds));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleCopyQueries() {
    if (
      simulation.combinedQueries.length === 0 ||
      typeof navigator === "undefined" ||
      !navigator.clipboard?.writeText
    ) {
      return;
    }
    const text = simulation.combinedQueries.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQueries(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedQueries(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts; leave state unchanged.
    }
  }

  const quotaHigh = simulation.usagePercentBefore >= 85;
  const projectedQuotaHigh = simulation.usagePercentAfter >= 85;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="space-y-6"
    >
      {/* Top summary bar & storage quota impact */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Mailbox Overview</CardTitle>
              <CardDescription>
                Read-only dry-run summary across all 7 cleanup tools. Open any module to inspect headers or run batches.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={quotaHigh ? "warning" : "neutral"} className="font-mono tabular-nums">
                {snapshot.storageUsedGb.toFixed(2)} / {snapshot.quotaGb.toFixed(1)} GB used
              </Badge>
              <Badge variant="accent" className="font-mono tabular-nums">
                Batch cap {formatCount(MAX_BATCH_SIZE)}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          {/* Storage quota progress bar */}
          <div className="space-y-2 rounded-md border border-border bg-secondary/50 p-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs font-medium text-foreground">
                Gmail Storage Projection
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                Current{" "}
                <strong className="font-semibold text-foreground">
                  {simulation.usagePercentBefore.toFixed(1)}%
                </strong>
                {simulation.freedMb > 0 ? (
                  <>
                    {" "}
                    &rarr; Projected{" "}
                    <strong
                      className={cn(
                        "font-semibold",
                        projectedQuotaHigh ? "text-[#92400E]" : "text-[#0F766E]"
                      )}
                    >
                      {simulation.projectedUsedGb.toFixed(2)} GB ({simulation.usagePercentAfter.toFixed(1)}%)
                    </strong>
                  </>
                ) : (
                  " (select storage cleaners below to project savings)"
                )}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Projected Gmail storage usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(simulation.usagePercentAfter)}
              className="relative h-2.5 w-full overflow-hidden rounded-full bg-border"
            >
              {/* Current baseline marker */}
              <div
                className="absolute inset-y-0 left-0 bg-[#CBD5E1]"
                style={{ width: `${simulation.usagePercentBefore}%` }}
              />
              {/* Projected usage */}
              <motion.div
                className={cn(
                  "relative h-full rounded-full",
                  projectedQuotaHigh ? "bg-[#B45309]" : "bg-[#0F766E]"
                )}
                initial={false}
                animate={{ width: `${simulation.usagePercentAfter}%` }}
                transition={{ duration: 0.25, ease: "easeOut" }}
              />
            </div>
          </div>

          {/* 4-metric KPI strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-border bg-card p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Unread Backlog</span>
                <Inbox className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {formatCount(snapshot.unreadBacklogCount)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Headers scanned via <code className="font-mono">is:unread</code>
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Recoverable Storage</span>
                <HardDrive className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {formatStorageMb(snapshot.totalRecoverableMb)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Trash, spam, attachments &amp; categories
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Stale Mail (&gt; 90d)</span>
                <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {formatCount(snapshot.staleOver90dCount)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Unstarred threads older than 90 days
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>VIP Shielded</span>
                <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {formatCount(snapshot.vipProtectedUnreadCount)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Protected by {snapshot.activeVipRulesCount} active rules
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 7-Tool Matrix & What-If Dry-Run Simulator */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Cleanup Modules &amp; Dry-Run Simulator</CardTitle>
              <CardDescription>
                Check modules to estimate batch count and storage impact before opening individual tools.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={selectReclaimable}>
                Select Reclaimable
              </Button>
              <Button variant="outline" size="sm" onClick={selectAllCleaners}>
                Select All
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={clearSelection}
                disabled={selectedIds.size === 0}
              >
                Clear
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {snapshot.buckets.map((bucket) => {
              const checked = selectedIds.has(bucket.id);
              const batchCount = calculateBatchPlan(bucket.candidateCount).totalBatches;

              return (
                <div
                  key={bucket.id}
                  className={cn(
                    "flex flex-col gap-3 px-6 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between",
                    checked && bucket.selectable ? "bg-[#0F766E]/[0.04]" : "hover:bg-secondary/40"
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {bucket.selectable ? (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBucket(bucket.id)}
                        aria-label={`Include ${bucket.title} in cleanup simulation`}
                        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      />
                    ) : (
                      <span
                        title="Protective rule set (read-only)"
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-[#0F766E]"
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {bucket.title}
                        </span>
                        <Badge variant="neutral" className="font-mono text-[11px]">
                          {bucket.dayLabel}
                        </Badge>
                        {bucket.destructive && (
                          <Badge variant="error" className="text-[11px]">
                            Permanent delete
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{bucket.actionSummary}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {bucket.query}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 sm:justify-end">
                    <div className="grid grid-cols-3 gap-4 text-right font-mono text-xs tabular-nums">
                      <div>
                        <div className="text-[11px] font-sans text-muted-foreground">Messages</div>
                        <div className="font-semibold text-foreground">
                          {formatCount(bucket.candidateCount)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-muted-foreground">Storage</div>
                        <div className="font-semibold text-foreground">
                          {bucket.recoverableMb > 0 ? formatStorageMb(bucket.recoverableMb) : "0 MB"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-muted-foreground">Batches</div>
                        <div className="font-semibold text-foreground">
                          {bucket.selectable ? formatCount(batchCount) : "--"}
                        </div>
                      </div>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenTab(bucket.id)}
                      className="shrink-0"
                    >
                      Open
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Simulation summary footer */}
          <div className="flex flex-col gap-3 border-t border-border bg-secondary/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-foreground">
                <span>
                  Selected:{" "}
                  <strong>{simulation.selectedBucketsCount}</strong> modules
                </span>
                <span>
                  Messages:{" "}
                  <strong>{formatCount(simulation.totalMessagesAffected)}</strong>
                </span>
                <span>
                  Freed:{" "}
                  <strong className="text-[#0F766E]">
                    {formatStorageMb(simulation.freedMb)}
                  </strong>
                </span>
                <span>
                  API Calls:{" "}
                  <strong>{formatCount(simulation.batchPlan.totalBatches)}</strong>{" "}
                  batches (~{simulation.batchPlan.estimatedSeconds}s)
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Scope: <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code> (header-only ID listing + batchModify).
              </p>
            </div>

            <Button
              variant="default"
              size="sm"
              onClick={handleCopyQueries}
              disabled={simulation.combinedQueries.length === 0}
            >
              {copiedQueries ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied Queries
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Queries ({simulation.combinedQueries.length})
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

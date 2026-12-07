import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  Inbox,
  Paperclip,
  RotateCcw,
  Search,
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
  ACCOUNT_QUOTA_GB,
  INITIAL_STORAGE_USED_GB,
  INITIAL_TRASH_SPAM_CLUSTERS,
} from "@/data/sampleTrashSpam";
import {
  buildTrashSpamQuery,
  calculateBatchPlan,
  calculateStorageImpact,
  daysUntilAutoPurge,
  filterTrashSpamItems,
  formatCount,
  formatStorageMb,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  type BucketFilter,
  type TrashSpamAgeFilter,
  type TrashSpamCluster,
} from "@/lib/trashSpamPlan";
import { cn } from "@/lib/utils";

const BUCKET_OPTIONS: Array<{ value: BucketFilter; label: string }> = [
  { value: "all", label: "Trash & Spam" },
  { value: "trash", label: "Trash only" },
  { value: "spam", label: "Spam only" },
];

const AGE_OPTIONS: Array<{ value: TrashSpamAgeFilter; label: string }> = [
  { value: "all", label: "Any age" },
  { value: "7d", label: "> 7d" },
  { value: "30d", label: "> 30d" },
];

interface PurgeRunState {
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
  targetIds: string[];
  targetSizeMb: number;
}

interface PurgeCompleteSummary {
  deletedCount: number;
  freedMb: number;
  batchesUsed: number;
  elapsedSec: string;
}

export function TrashSpamCleaner() {
  const [clusters, setClusters] = useState<TrashSpamCluster[]>(INITIAL_TRASH_SPAM_CLUSTERS);
  const [currentUsedGb, setCurrentUsedGb] = useState<number>(INITIAL_STORAGE_USED_GB);
  const [bucket, setBucket] = useState<BucketFilter>("all");
  const [age, setAge] = useState<TrashSpamAgeFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(["trash-ci-bundles", "trash-retail-promos", "spam-ad-networks", "spam-fake-alerts"])
  );
  const [focusedId, setFocusedId] = useState<string>("trash-ci-bundles");

  const [confirmTargetIds, setConfirmTargetIds] = useState<string[] | null>(null);
  const [ackPermanentDelete, setAckPermanentDelete] = useState(false);
  const [runningState, setRunningState] = useState<PurgeRunState | null>(null);
  const [completedSummary, setCompletedSummary] = useState<PurgeCompleteSummary | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const visibleClusters = useMemo(
    () => filterTrashSpamItems(clusters, bucket, age, search),
    [clusters, bucket, age, search]
  );

  const activeFocusedCluster =
    visibleClusters.find((c) => c.id === focusedId) ?? visibleClusters[0] ?? null;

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

      if (visibleClusters.length === 0 || confirmTargetIds !== null || runningState !== null) {
        return;
      }

      const currentIndex = visibleClusters.findIndex(
        (c) => c.id === activeFocusedCluster?.id
      );

      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = Math.min(visibleClusters.length - 1, Math.max(0, currentIndex + 1));
        setFocusedId(visibleClusters[nextIndex].id);
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        const prevIndex = Math.max(0, currentIndex - 1);
        setFocusedId(visibleClusters[prevIndex].id);
      } else if ((event.key === "x" || event.key === "X") && activeFocusedCluster) {
        event.preventDefault();
        if (!activeFocusedCluster.kept) {
          toggleSelection(activeFocusedCluster.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleClusters, activeFocusedCluster, confirmTargetIds, runningState]);

  const storageImpact = useMemo(
    () =>
      calculateStorageImpact({
        items: clusters,
        selectedIds,
        currentUsedGb,
        quotaGb: ACCOUNT_QUOTA_GB,
      }),
    [clusters, selectedIds, currentUsedGb]
  );

  const liveQuery = useMemo(
    () => buildTrashSpamQuery({ bucket, age, search }),
    [bucket, age, search]
  );

  const selectableVisible = visibleClusters.filter((c) => !c.kept);
  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((c) => selectedIds.has(c.id));

  function toggleSelection(id: string) {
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

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        selectableVisible.forEach((c) => next.delete(c.id));
      } else {
        selectableVisible.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function toggleKeep(id: string) {
    setClusters((prev) =>
      prev.map((c) => (c.id === id ? { ...c, kept: !c.kept } : c))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function openConfirmDialog(targetIds: string[]) {
    setAckPermanentDelete(false);
    setConfirmTargetIds(targetIds);
  }

  function runPurgeForIds(targetIds: string[]) {
    setConfirmTargetIds(null);
    setAckPermanentDelete(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    const targets = clusters.filter(
      (c) => targetIds.includes(c.id) && c.messageCount > 0 && !c.kept
    );
    const totalMessages = targets.reduce((sum, c) => sum + c.messageCount, 0);
    const totalSizeMb = targets.reduce((sum, c) => sum + c.totalSizeMb, 0);
    if (totalMessages === 0) return;

    const plan = calculateBatchPlan(totalMessages);
    const startedAt = performance.now();

    setCompletedSummary(null);
    setRunningState({
      totalMessages,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches: plan.totalBatches,
      targetIds,
      targetSizeMb: totalSizeMb,
    });

    let batch = 1;
    let processed = 0;

    const step = () => {
      const remaining = totalMessages - processed;
      const chunk = Math.min(MAX_BATCH_SIZE, remaining);
      processed += chunk;

      setRunningState({
        totalMessages,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches: plan.totalBatches,
        targetIds,
        targetSizeMb: totalSizeMb,
      });

      if (batch >= plan.totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setClusters((prev) =>
          prev.map((c) =>
            targetIds.includes(c.id) ? { ...c, messageCount: 0, totalSizeMb: 0 } : c
          )
        );
        setSelectedIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setCurrentUsedGb((prev) => Math.max(0, Number((prev - totalSizeMb / 1024).toFixed(2))));
        setRunningState(null);
        setCompletedSummary({
          deletedCount: totalMessages,
          freedMb: totalSizeMb,
          batchesUsed: plan.totalBatches,
          elapsedSec,
        });
        timerRef.current = null;
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(step, 130);
    };

    timerRef.current = window.setTimeout(step, 130);
  }

  function handleResetSample() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunningState(null);
    setCompletedSummary(null);
    setConfirmTargetIds(null);
    setAckPermanentDelete(false);
    setClusters(INITIAL_TRASH_SPAM_CLUSTERS);
    setCurrentUsedGb(INITIAL_STORAGE_USED_GB);
    setBucket("all");
    setAge("all");
    setSearch("");
    setSelectedIds(
      new Set(["trash-ci-bundles", "trash-retail-promos", "spam-ad-networks", "spam-fake-alerts"])
    );
    setFocusedId("trash-ci-bundles");
  }

  const confirmClusters = useMemo(() => {
    if (!confirmTargetIds) return [];
    return clusters.filter(
      (c) => confirmTargetIds.includes(c.id) && c.messageCount > 0 && !c.kept
    );
  }, [clusters, confirmTargetIds]);

  const confirmCount = confirmClusters.reduce((sum, c) => sum + c.messageCount, 0);
  const confirmSizeMb = confirmClusters.reduce((sum, c) => sum + c.totalSizeMb, 0);
  const confirmPlan = calculateBatchPlan(confirmCount);

  return (
    <div className="space-y-5 pb-24">
      {/* Storage Quota & Recovery Overview */}
      <QuotaBarCard
        currentUsedGb={currentUsedGb}
        quotaGb={ACCOUNT_QUOTA_GB}
        impact={storageImpact}
      />

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="In Trash"
          value={formatStorageMb(storageImpact.trashSizeMb)}
          subtext={`${formatCount(storageImpact.trashCount)} messages`}
        />
        <KpiCard
          label="In Spam"
          value={formatStorageMb(storageImpact.spamSizeMb)}
          subtext={`${formatCount(storageImpact.spamCount)} messages`}
        />
        <KpiCard
          label="Queued to purge"
          value={formatStorageMb(storageImpact.selectedSizeMb)}
          subtext={`${formatCount(storageImpact.selectedCount)} messages selected`}
          accent={storageImpact.selectedCount > 0}
        />
        <KpiCard
          label="batchDelete calls"
          value={formatCount(storageImpact.batchPlan.totalBatches)}
          subtext={
            storageImpact.batchPlan.totalBatches > 0
              ? `~${storageImpact.batchPlan.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "Select items below"
          }
        />
      </div>

      {/* Completion Summary Banner */}
      <AnimatePresence>
        {completedSummary && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#15803D]/30 bg-[#15803D]/10 px-4 py-3 text-sm text-[#14532D]"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
              <span>
                Permanently deleted{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatCount(completedSummary.deletedCount)}
                </span>{" "}
                emails, freeing{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatStorageMb(completedSummary.freedMb)}
                </span>{" "}
                across{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {completedSummary.batchesUsed}
                </span>{" "}
                API call{completedSummary.batchesUsed === 1 ? "" : "s"} in{" "}
                <span className="font-mono tabular-nums">{completedSummary.elapsedSec}s</span>.
              </span>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleResetSample}>
              Restore preview data
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter & Query Toolbar */}
      <Card className="p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sender or subject..."
              aria-label="Filter sender or subject"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-12 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Folder filter">
              {BUCKET_OPTIONS.map((opt) => {
                const active = bucket === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBucket(opt.value)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="hidden h-4 w-px bg-border sm:block" />

            <div className="flex items-center gap-1" role="group" aria-label="Age filter">
              {AGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAge(opt.value)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    age === opt.value
                      ? "border-foreground/30 bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
          <div className="flex items-center gap-2 overflow-x-auto">
            <span className="shrink-0 font-medium text-muted-foreground">Live query:</span>
            <code className="rounded bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground">
              {liveQuery}
            </code>
          </div>

          <button
            type="button"
            onClick={handleResetSample}
            className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset sample
          </button>
        </div>
      </Card>

      {/* Master-Detail Split Workbench */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Trash & Spam Cluster List */}
        <Card className="overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-4 py-2.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                disabled={selectableVisible.length === 0 || runningState !== null}
                className="h-4 w-4 rounded border-border accent-[#0F766E] focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span>
                Select visible ({selectableVisible.length})
              </span>
            </label>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatCount(storageImpact.keptCount)} kept safe
            </span>
          </div>

          {visibleClusters.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <Inbox className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No matching items in Trash or Spam
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Clear your search or folder filter, or restore the sample preview data.
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setBucket("all");
                    setAge("all");
                    setSearch("");
                  }}
                >
                  Clear filters
                </Button>
                <Button type="button" size="sm" onClick={handleResetSample}>
                  Restore sample
                </Button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Trash and Spam clusters">
              {visibleClusters.map((cluster) => {
                const isSelected = selectedIds.has(cluster.id) && !cluster.kept;
                const isFocused = activeFocusedCluster?.id === cluster.id;
                const remainingDays = daysUntilAutoPurge(cluster.oldestDaysInFolder);

                return (
                  <li
                    key={cluster.id}
                    onClick={() => setFocusedId(cluster.id)}
                    className={cn(
                      "group flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors",
                      isFocused ? "bg-secondary/70" : "hover:bg-secondary/40",
                      isSelected && "bg-[#0F766E]/[0.04]"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={cluster.kept || runningState !== null}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelection(cluster.id)}
                        aria-label={`Select ${cluster.senderName} for deletion`}
                        className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                      />

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {cluster.senderName}
                          </span>
                          <Badge
                            variant={cluster.bucket === "spam" ? "warning" : "neutral"}
                            className="px-1.5 py-0 text-[10px] uppercase tracking-wide"
                          >
                            {cluster.bucket}
                          </Badge>
                          {cluster.kept && (
                            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                              Kept
                            </Badge>
                          )}
                          {cluster.likelyImportant && !cluster.kept && (
                            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                              Check first
                            </Badge>
                          )}
                        </div>

                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {cluster.sampleSubject}
                        </p>

                        <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                          {cluster.senderEmail} · {cluster.oldestDaysInFolder}d in folder ·{" "}
                          {remainingDays === 0 ? "auto-purges today" : `${remainingDays}d left`}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleKeep(cluster.id);
                        }}
                        disabled={runningState !== null}
                        title={
                          cluster.kept
                            ? "Allow in purge queue"
                            : "Keep out of purge queue"
                        }
                        aria-label={
                          cluster.kept
                            ? `Allow ${cluster.senderName} in purge queue`
                            : `Keep ${cluster.senderName} out of purge queue`
                        }
                        className={cn(
                          "rounded-md p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          cluster.kept
                            ? "bg-[#0F766E]/10 text-[#0F766E]"
                            : "text-muted-foreground opacity-60 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                        )}
                      >
                        <Shield className="h-4 w-4" />
                      </button>

                      <div className="w-24 text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatStorageMb(cluster.totalSizeMb)}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatCount(cluster.messageCount)} msgs
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right: Dry-Run Header Inspector */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          {activeFocusedCluster ? (
            <ClusterInspector
              cluster={activeFocusedCluster}
              disabled={runningState !== null}
              onToggleKeep={() => toggleKeep(activeFocusedCluster.id)}
              onPurgeSingle={() => openConfirmDialog([activeFocusedCluster.id])}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-foreground">No item selected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a cluster on the left to inspect its email headers before permanent deletion.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Scope Transparency Footer Strip */}
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
          <span>
            Dry-run inspection uses <code className="font-mono text-foreground">From</code>,{" "}
            <code className="font-mono text-foreground">Subject</code>, and{" "}
            <code className="font-mono text-foreground">Date</code> headers only (
            <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>).
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">1,000 IDs / batchDelete</span>
      </div>

      {/* Floating Bottom Action Dock */}
      <AnimatePresence>
        {(storageImpact.selectedCount > 0 || runningState !== null) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="fixed bottom-5 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-lg border border-[#1E293B] bg-[#0F172A] px-4 py-3 text-white shadow-xl"
          >
            {runningState ? (
              <div className="space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">
                    Running <code className="font-mono">batchDelete</code> · Batch{" "}
                    <span className="font-mono tabular-nums">
                      {runningState.currentBatch} / {runningState.totalBatches}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {formatCount(runningState.processedMessages)} /{" "}
                    {formatCount(runningState.totalMessages)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-700">
                  <motion.div
                    className="h-full bg-[#14B8A6]"
                    initial={{ width: 0 }}
                    animate={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (runningState.processedMessages / runningState.totalMessages) * 100
                        )
                      )}%`,
                    }}
                    transition={{ duration: 0.12, ease: "easeOut" }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs">
                  <p className="font-medium text-white">
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCount(storageImpact.selectedCount)}
                    </span>{" "}
                    emails queued · frees{" "}
                    <span className="font-mono font-semibold tabular-nums text-[#5EEAD4]">
                      {formatStorageMb(storageImpact.selectedSizeMb)}
                    </span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                    {storageImpact.batchPlan.totalBatches} API batch
                    {storageImpact.batchPlan.totalBatches === 1 ? "" : "es"} · permanent deletion
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-slate-200 hover:bg-slate-800 hover:text-white"
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Clear
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() =>
                      openConfirmDialog(
                        clusters
                          .filter((c) => selectedIds.has(c.id) && !c.kept && c.messageCount > 0)
                          .map((c) => c.id)
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Empty Selected
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Irreversible Purge Confirmation Dialog */}
      <Dialog
        open={confirmTargetIds !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmTargetIds(null);
            setAckPermanentDelete(false);
          }
        }}
      >
        <DialogContent>
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 text-[#B91C1C]">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle>Permanently delete {formatCount(confirmCount)} emails?</DialogTitle>
              <DialogDescription>
                Unlike marking read, <code className="font-mono text-xs text-foreground">batchDelete</code>{" "}
                cannot be undone. Gmail will free{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatStorageMb(confirmSizeMb)}
                </span>{" "}
                across{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {confirmPlan.totalBatches}
                </span>{" "}
                API call{confirmPlan.totalBatches === 1 ? "" : "s"}.
              </DialogDescription>
            </div>
          </div>

          <ul className="mt-4 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-border bg-secondary/40 p-3 text-xs">
            {confirmClusters.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">
                  {c.senderName}{" "}
                  <span className="font-mono text-[11px] uppercase text-muted-foreground">
                    ({c.bucket})
                  </span>
                </span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {formatCount(c.messageCount)} · {formatStorageMb(c.totalSizeMb)}
                </span>
              </li>
            ))}
          </ul>

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-card p-3 text-xs text-foreground">
            <input
              type="checkbox"
              checked={ackPermanentDelete}
              onChange={(e) => setAckPermanentDelete(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border accent-[#B91C1C]"
            />
            <span>
              I checked the sample headers and understand these messages cannot be recovered once
              deleted.
            </span>
          </label>

          <div className="mt-5 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirmTargetIds(null);
                setAckPermanentDelete(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!ackPermanentDelete || confirmCount === 0}
              onClick={() => confirmTargetIds && runPurgeForIds(confirmTargetIds)}
            >
              Permanently Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QuotaBarCard({
  currentUsedGb,
  quotaGb,
  impact,
}: {
  currentUsedGb: number;
  quotaGb: number;
  impact: ReturnType<typeof calculateStorageImpact>;
}) {
  const basePercent = Math.max(
    0,
    impact.usagePercentBefore - impact.trashPercentOfQuota - impact.spamPercentOfQuota
  );

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
            <HardDrive className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Google Account Storage</p>
            <p className="font-mono text-base font-semibold tabular-nums text-foreground">
              {currentUsedGb.toFixed(2)} GB{" "}
              <span className="font-normal text-muted-foreground">/ {quotaGb.toFixed(0)} GB used</span>
              <span className="ml-2 text-xs font-medium text-muted-foreground">
                ({impact.usagePercentBefore}%)
              </span>
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <p className="text-xs font-medium text-muted-foreground">Projected after purge</p>
          <p
            className={cn(
              "font-mono text-base font-semibold tabular-nums",
              impact.selectedCount > 0 ? "text-[#0F766E]" : "text-foreground"
            )}
          >
            {impact.projectedUsedGb.toFixed(2)} GB{" "}
            <span className="text-xs font-normal text-muted-foreground">
              ({impact.usagePercentAfter}%)
            </span>
          </p>
        </div>
      </div>

      {/* Segmented Storage Bar */}
      <div
        className="mt-3.5 flex h-2.5 w-full overflow-hidden rounded-full bg-secondary"
        role="img"
        aria-label={`Storage breakdown: ${currentUsedGb.toFixed(2)} GB used of ${quotaGb} GB`}
      >
        <div
          style={{ width: `${basePercent}%` }}
          className="h-full bg-[#334155]"
          title="Inbox & Drive"
        />
        <div
          style={{ width: `${impact.trashPercentOfQuota}%` }}
          className="h-full bg-[#0F766E]"
          title={`Trash: ${formatStorageMb(impact.trashSizeMb)}`}
        />
        <div
          style={{ width: `${impact.spamPercentOfQuota}%` }}
          className="h-full bg-[#B45309]"
          title={`Spam: ${formatStorageMb(impact.spamSizeMb)}`}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#334155]" />
          Inbox &amp; Drive
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
          Trash ({formatStorageMb(impact.trashSizeMb)})
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <span className="h-2 w-2 rounded-full bg-[#B45309]" />
          Spam ({formatStorageMb(impact.spamSizeMb)})
        </span>
      </div>
    </Card>
  );
}

function KpiCard({
  label,
  value,
  subtext,
  accent = false,
}: {
  label: string;
  value: string;
  subtext: string;
  accent?: boolean;
}) {
  return (
    <Card className="p-3.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-xl font-semibold tabular-nums tracking-tight",
          accent ? "text-[#0F766E]" : "text-foreground"
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{subtext}</p>
    </Card>
  );
}

function ClusterInspector({
  cluster,
  disabled,
  onToggleKeep,
  onPurgeSingle,
}: {
  cluster: TrashSpamCluster;
  disabled: boolean;
  onToggleKeep: () => void;
  onPurgeSingle: () => void;
}) {
  const plan = calculateBatchPlan(cluster.messageCount);
  const remainingDays = daysUntilAutoPurge(cluster.oldestDaysInFolder);

  return (
    <div className="flex h-full flex-col justify-between space-y-5">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-foreground">
                {cluster.senderName}
              </h2>
              <Badge variant={cluster.bucket === "spam" ? "warning" : "neutral"}>
                in:{cluster.bucket}
              </Badge>
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {cluster.senderEmail}
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            variant={cluster.kept ? "secondary" : "outline"}
            disabled={disabled}
            onClick={onToggleKeep}
          >
            <Shield className="h-3.5 w-3.5" />
            {cluster.kept ? "Kept safe" : "Keep out of purge"}
          </Button>
        </div>

        {cluster.likelyImportant && !cluster.kept && (
          <div className="flex items-start gap-2.5 rounded-md border border-[#B45309]/30 bg-[#B45309]/10 px-3 py-2.5 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Header looks like a billing receipt or large export attachment. Keep it out of the
              purge queue if you still need a copy.
            </span>
          </div>
        )}

        {/* DryRunService Sample Header Card */}
        <div className="space-y-2 rounded-md border border-border bg-secondary/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>Dry-run sample header</span>
            <span className="font-mono tabular-nums">{cluster.sampleDate}</span>
          </div>
          <p className="text-sm font-medium text-foreground">{cluster.sampleSubject}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{cluster.snippet}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span>{formatCount(cluster.messageCount)} matching emails</span>
            <span>·</span>
            <span>{formatStorageMb(cluster.totalSizeMb)}</span>
            {cluster.hasAttachment && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-foreground">
                  <Paperclip className="h-3 w-3" />
                  Attachments
                </span>
              </>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-card p-3 text-xs">
          <div>
            <dt className="text-muted-foreground">Auto-purge countdown</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {remainingDays === 0 ? "Due today" : `${remainingDays} days left`}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">API batch calls</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {plan.totalBatches} call{plan.totalBatches === 1 ? "" : "s"} (~{plan.estimatedSeconds}s)
            </dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-border pt-4">
        <Button
          type="button"
          variant="destructive"
          className="w-full"
          disabled={disabled || cluster.kept || cluster.messageCount === 0}
          onClick={onPurgeSingle}
        >
          <Trash2 className="h-4 w-4" />
          {cluster.kept
            ? "Protected from purge"
            : `Permanently Delete ${formatCount(cluster.messageCount)} (${formatStorageMb(cluster.totalSizeMb)})`}
        </Button>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Inbox,
  MailCheck,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  X,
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
  INITIAL_CLUSTERS,
  type AgeFilter,
  type MailCategory,
  type SenderCluster,
} from "@/data/sampleInbox";
import {
  buildGmailQuery,
  calculateBatchPlan,
  formatCount,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  UNREAD_LABEL,
} from "@/lib/batchPlan";
import { cn } from "@/lib/utils";

const CATEGORIES: Array<MailCategory | "All"> = [
  "All",
  "Promotions",
  "Updates",
  "Social",
  "Primary",
];

const AGE_OPTIONS: Array<{ value: AgeFilter; label: string; minDays: number }> = [
  { value: "all", label: "Any age", minDays: 0 },
  { value: "30d", label: "> 30d", minDays: 30 },
  { value: "90d", label: "> 90d", minDays: 90 },
  { value: "365d", label: "> 1y", minDays: 365 },
];

interface UndoSnapshot {
  clusters: SenderCluster[];
  clearedCount: number;
  elapsedSec: string;
}

export function CleanupWorkbench() {
  const [clusters, setClusters] = useState<SenderCluster[]>(INITIAL_CLUSTERS);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<MailCategory | "All">("All");
  const [age, setAge] = useState<AgeFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(["github", "linkedin"]));
  const [focusedId, setFocusedId] = useState<string>("github");

  const [confirmTargetIds, setConfirmTargetIds] = useState<string[] | null>(null);
  const [runningState, setRunningState] = useState<{
    totalMessages: number;
    processedMessages: number;
    currentBatch: number;
    totalBatches: number;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const minDays = AGE_OPTIONS.find((opt) => opt.value === age)?.minDays ?? 0;

  const visibleClusters = useMemo(() => {
    const query = search.trim().toLowerCase();
    return clusters.filter((c) => {
      if (c.unreadCount <= 0) return false;
      if (category !== "All" && c.category !== category) return false;
      if (minDays > 0 && c.oldestDaysAgo < minDays) return false;
      if (query.length > 0) {
        const hay = `${c.senderName} ${c.senderEmail} ${c.sampleHeaders
          .map((h) => h.subject)
          .join(" ")}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [clusters, category, minDays, search]);

  const activeFocusedCluster =
    visibleClusters.find((c) => c.id === focusedId) ?? visibleClusters[0] ?? null;

  // Keyboard navigation: `/` focuses search, `J`/`K` moves row focus, `X` toggles selection.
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
        if (!activeFocusedCluster.protectedVip) {
          toggleSelection(activeFocusedCluster.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleClusters, activeFocusedCluster, confirmTargetIds, runningState]);

  const totalUnread = useMemo(
    () => clusters.reduce((sum, c) => sum + c.unreadCount, 0),
    [clusters]
  );

  const protectedUnread = useMemo(
    () => clusters.filter((c) => c.protectedVip).reduce((sum, c) => sum + c.unreadCount, 0),
    [clusters]
  );

  const selectedClusters = useMemo(
    () =>
      clusters.filter(
        (c) => selectedIds.has(c.id) && c.unreadCount > 0 && !c.protectedVip
      ),
    [clusters, selectedIds]
  );

  const selectedUnreadCount = useMemo(
    () => selectedClusters.reduce((sum, c) => sum + c.unreadCount, 0),
    [selectedClusters]
  );

  const selectedPlan = useMemo(
    () => calculateBatchPlan(selectedUnreadCount),
    [selectedUnreadCount]
  );

  const gmailQuery = useMemo(
    () =>
      buildGmailQuery({
        category,
        age,
        search,
        excludeProtected: true,
      }),
    [category, age, search]
  );

  const selectableVisible = visibleClusters.filter((c) => !c.protectedVip);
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

  function toggleVipShield(id: string) {
    setClusters((prev) =>
      prev.map((c) => (c.id === id ? { ...c, protectedVip: !c.protectedVip } : c))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function runCleanupForIds(targetIds: string[]) {
    setConfirmTargetIds(null);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    const targets = clusters.filter(
      (c) => targetIds.includes(c.id) && c.unreadCount > 0 && !c.protectedVip
    );
    const totalMessages = targets.reduce((sum, c) => sum + c.unreadCount, 0);
    if (totalMessages === 0) return;

    const plan = calculateBatchPlan(totalMessages);
    const previousClusters = clusters.map((c) => ({ ...c }));
    const startedAt = performance.now();

    setUndoSnapshot(null);
    setRunningState({
      totalMessages,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches: plan.totalBatches,
    });

    let batch = 1;
    let processed = 0;

    const tick = () => {
      const remaining = totalMessages - processed;
      const chunk = Math.min(MAX_BATCH_SIZE, remaining);
      processed += chunk;

      setRunningState({
        totalMessages,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches: plan.totalBatches,
      });

      if (batch >= plan.totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setClusters((prev) =>
          prev.map((c) => (targetIds.includes(c.id) ? { ...c, unreadCount: 0 } : c))
        );
        setSelectedIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setRunningState(null);
        setUndoSnapshot({
          clusters: previousClusters,
          clearedCount: totalMessages,
          elapsedSec,
        });
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(tick, 130);
    };

    timerRef.current = window.setTimeout(tick, 130);
  }

  function handleUndo() {
    if (!undoSnapshot) return;
    setClusters(undoSnapshot.clusters);
    setUndoSnapshot(null);
  }

  function handleResetSample() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setRunningState(null);
    setUndoSnapshot(null);
    setClusters(INITIAL_CLUSTERS);
    setSearch("");
    setCategory("All");
    setAge("all");
    setSelectedIds(new Set(["github", "linkedin"]));
    setFocusedId("github");
  }

  const confirmClusters = useMemo(() => {
    if (!confirmTargetIds) return [];
    return clusters.filter(
      (c) => confirmTargetIds.includes(c.id) && c.unreadCount > 0 && !c.protectedVip
    );
  }, [clusters, confirmTargetIds]);

  const confirmCount = confirmClusters.reduce((sum, c) => sum + c.unreadCount, 0);
  const confirmPlan = calculateBatchPlan(confirmCount);

  return (
    <div className="space-y-5 pb-24">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Unread in sample"
          value={formatCount(totalUnread)}
          subtext={`${clusters.filter((c) => c.unreadCount > 0).length} active senders`}
        />
        <KpiCard
          label="Selected for cleanup"
          value={formatCount(selectedUnreadCount)}
          subtext={`${selectedClusters.length} senders queued`}
          accent={selectedUnreadCount > 0}
        />
        <KpiCard
          label="Gmail API batches"
          value={formatCount(selectedPlan.totalBatches)}
          subtext={
            selectedPlan.totalBatches > 0
              ? `~${selectedPlan.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "Select senders below"
          }
        />
        <KpiCard
          label="VIP shielded"
          value={formatCount(protectedUnread)}
          subtext="Excluded from bulk actions"
        />
      </div>

      {/* Filter & Search Toolbar */}
      <Card className="p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter senders or subjects..."
              aria-label="Filter senders or subjects"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-14 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Category filter">
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                const count = clusters
                  .filter((c) => c.unreadCount > 0 && (cat === "All" || c.category === cat))
                  .reduce((sum, c) => sum + c.unreadCount, 0);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    <span>{cat}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {formatCount(count)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="h-4 w-px bg-border hidden sm:block" />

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
              {gmailQuery}
            </code>
          </div>

          <button
            type="button"
            onClick={handleResetSample}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1.5 py-0.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset sample
          </button>
        </div>
      </Card>

      {/* Master-Detail Split Workbench */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Sender Cluster List */}
        <Card className="overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-4 py-2.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                disabled={selectableVisible.length === 0}
                className="h-4 w-4 rounded border-border accent-[#0F766E] focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span>
                Select visible ({selectableVisible.length} unprotected)
              </span>
            </label>
            <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
              J / K move · X select
            </span>
          </div>

          {visibleClusters.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <Inbox className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                {totalUnread === 0 ? "Inbox Zero reached" : "No senders match these filters"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                {totalUnread === 0
                  ? "Every unread message in this preview has been marked as read."
                  : "Try clearing your search term or switching back to All categories."}
              </p>
              <div className="mt-4 flex gap-2">
                {totalUnread === 0 ? (
                  <Button type="button" size="sm" variant="outline" onClick={handleResetSample}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore sample inbox
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setCategory("All");
                      setAge("all");
                    }}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border" role="listbox" aria-label="Unread sender clusters">
              {visibleClusters.map((cluster) => {
                const isSelected = selectedIds.has(cluster.id) && !cluster.protectedVip;
                const isFocused = activeFocusedCluster?.id === cluster.id;

                return (
                  <li
                    key={cluster.id}
                    onClick={() => setFocusedId(cluster.id)}
                    className={cn(
                      "group relative flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors",
                      isFocused ? "bg-[#0F766E]/[0.05]" : "hover:bg-secondary/60"
                    )}
                  >
                    {isFocused && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-0.5 bg-[#0F766E]"
                      />
                    )}

                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={cluster.protectedVip}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelection(cluster.id)}
                        aria-label={`Select ${cluster.senderName}`}
                        className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                      />

                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary font-mono text-xs font-semibold text-foreground">
                        {cluster.senderName.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium text-foreground">
                            {cluster.senderName}
                          </p>
                          <Badge variant="neutral" className="hidden px-1.5 py-0 text-[10px] sm:inline-flex">
                            {cluster.category}
                          </Badge>
                          {cluster.protectedVip && (
                            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                              VIP
                            </Badge>
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {cluster.senderEmail} · oldest {cluster.oldestDaysAgo}d
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleVipShield(cluster.id);
                        }}
                        title={cluster.protectedVip ? "Remove VIP shield" : "Protect sender as VIP"}
                        aria-label={
                          cluster.protectedVip
                            ? `Remove VIP shield from ${cluster.senderName}`
                            : `Protect ${cluster.senderName} as VIP`
                        }
                        className={cn(
                          "rounded-md p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          cluster.protectedVip
                            ? "bg-[#0F766E]/10 text-[#0F766E]"
                            : "text-muted-foreground opacity-60 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                        )}
                      >
                        <Shield className="h-4 w-4" />
                      </button>

                      <div className="w-20 text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatCount(cluster.unreadCount)}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {cluster.totalSizeMb.toFixed(1)} MB
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right: Contextual Preview & Batch Inspector */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          {activeFocusedCluster ? (
            <SenderInspector
              cluster={activeFocusedCluster}
              onToggleShield={() => toggleVipShield(activeFocusedCluster.id)}
              onMarkSingle={() => setConfirmTargetIds([activeFocusedCluster.id])}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-foreground">No sender selected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a sender cluster on the left to inspect sample headers and API batch counts.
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
            Interactive Preview modeled on <code className="font-mono text-foreground">MarkReadService</code>.
            Header-only scope (<code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>); bodies are never read.
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">1,000 IDs / batchModify</span>
      </div>

      {/* Floating Bottom Action Dock / Live Batch Progress */}
      <AnimatePresence>
        {(selectedClusters.length > 0 || runningState !== null) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="fixed bottom-5 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-lg border border-[#1E293B] bg-[#0F172A] px-4 py-3 text-white shadow-xl"
          >
            {runningState ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">
                    Removing <code className="font-mono">{UNREAD_LABEL}</code> label · Batch{" "}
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm">
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(selectedUnreadCount)}
                  </span>{" "}
                  <span className="text-slate-300">
                    unread across {selectedClusters.length}{" "}
                    {selectedClusters.length === 1 ? "sender" : "senders"} ·{" "}
                    <span className="font-mono tabular-nums">
                      {selectedPlan.totalBatches}
                    </span>{" "}
                    API {selectedPlan.totalBatches === 1 ? "batch" : "batches"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-slate-300 hover:bg-slate-800 hover:text-white"
                  >
                    Clear
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setConfirmTargetIds(selectedClusters.map((c) => c.id))}
                    className="bg-[#0F766E] text-white hover:bg-[#0D655E]"
                  >
                    <MailCheck className="h-4 w-4" />
                    Mark {formatCount(selectedUnreadCount)} Read
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Optimistic Undo Toast */}
      <AnimatePresence>
        {undoSnapshot && !runningState && selectedClusters.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-5 right-5 z-40 flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-lg"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
            <span>
              Marked{" "}
              <span className="font-mono font-semibold tabular-nums">
                {formatCount(undoSnapshot.clearedCount)}
              </span>{" "}
              emails read in{" "}
              <span className="font-mono tabular-nums">{undoSnapshot.elapsedSec}s</span>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={handleUndo}>
              Undo
            </Button>
            <button
              type="button"
              onClick={() => setUndoSnapshot(null)}
              aria-label="Dismiss notification"
              className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirmation Dialog */}
      <Dialog
        open={confirmTargetIds !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTargetIds(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Confirm bulk mark as read</DialogTitle>
          <DialogDescription>
            Removes the <span className="font-mono text-foreground">{UNREAD_LABEL}</span> label from{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatCount(confirmCount)}
            </span>{" "}
            messages across{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatCount(confirmPlan.totalBatches)}
            </span>{" "}
            Gmail API <span className="font-mono text-foreground">batchModify</span> calls. No
            messages are deleted.
          </DialogDescription>
          <div className="mt-6 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setConfirmTargetIds(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => confirmTargetIds && runCleanupForIds(confirmTargetIds)}
            >
              Mark {formatCount(confirmCount)} Read
            </Button>
          </div>
        </DialogContent>
      </Dialog>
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
          "mt-1 font-mono text-2xl font-semibold tracking-tight tabular-nums",
          accent ? "text-[#0F766E]" : "text-foreground"
        )}
      >
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{subtext}</p>
    </Card>
  );
}

function SenderInspector({
  cluster,
  onToggleShield,
  onMarkSingle,
}: {
  cluster: SenderCluster;
  onToggleShield: () => void;
  onMarkSingle: () => void;
}) {
  const plan = calculateBatchPlan(cluster.unreadCount);

  return (
    <div className="flex h-full flex-col justify-between space-y-5">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-base font-semibold text-foreground">
                {cluster.senderName}
              </h3>
              {cluster.protectedVip && <Badge variant="accent">VIP Protected</Badge>}
            </div>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {cluster.senderEmail}
            </p>
          </div>
          <Badge variant="neutral">{cluster.category}</Badge>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-secondary/50 p-3 text-center">
          <div>
            <p className="text-[11px] text-muted-foreground">Unread</p>
            <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {formatCount(cluster.unreadCount)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Batches</p>
            <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {formatCount(plan.totalBatches)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Total size</p>
            <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {cluster.totalSizeMb.toFixed(1)} MB
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-foreground">Recent message headers</p>
            <span className="text-[11px] text-muted-foreground">Body never fetched</span>
          </div>
          <ul className="divide-y divide-border rounded-md border border-border bg-background">
            {cluster.sampleHeaders.map((header) => (
              <li key={header.id} className="px-3 py-2.5">
                <p className="line-clamp-1 text-xs font-medium text-foreground">
                  {header.subject}
                </p>
                <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                  <span>{header.date}</span>
                  <span className="tabular-nums">{header.sizeKb} KB</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button type="button" size="sm" variant="outline" onClick={onToggleShield}>
          <Shield className="h-3.5 w-3.5" />
          {cluster.protectedVip ? "Unprotect Sender" : "Protect as VIP"}
        </Button>

        <Button
          type="button"
          size="sm"
          disabled={cluster.protectedVip}
          onClick={onMarkSingle}
        >
          <MailCheck className="h-3.5 w-3.5" />
          Mark {formatCount(cluster.unreadCount)} Read
        </Button>
      </div>
    </div>
  );
}

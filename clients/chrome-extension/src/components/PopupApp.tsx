import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  MailCheck,
  RotateCcw,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  AccountActivityPanel,
  type AuthConnectionState,
} from "@/components/AccountActivityPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SAMPLE_SENDERS } from "@/data/sampleSenders";
import {
  buildGmailQuery,
  calculateBatchPlan,
  filterClusters,
  formatCount,
  formatSizeMb,
  MAX_BATCH_SIZE,
  UNREAD_LABEL,
  type AgeFilter,
  type MailCategory,
  type SenderCluster,
} from "@/lib/batchPlan";
import {
  connectOAuth,
  disconnectOAuth,
  isExtensionRuntime,
  pingOAuthConnection,
  runLiveMarkRead,
} from "@/lib/extensionBridge";
import {
  appendRunHistory,
  clearRunHistory,
  loadRunHistory,
  saveRunHistory,
  type RunHistoryEntry,
} from "@/lib/runHistory";
import { cn } from "@/lib/utils";

const CATEGORIES: MailCategory[] = ["All", "Promotions", "Updates", "Social"];
const AGE_OPTIONS: Array<{ value: AgeFilter; label: string }> = [
  { value: "all", label: "Any age" },
  { value: "30d", label: "> 30d" },
  { value: "90d", label: "> 90d" },
  { value: "365d", label: "> 1y" },
];

interface RunningBatchState {
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
}

interface UndoState {
  previousClusters: SenderCluster[];
  clearedCount: number;
  elapsedSec: string;
}

type PopupView = "cleanup" | "activity";

export function PopupApp() {
  const inExtension = useMemo(() => isExtensionRuntime(), []);
  const [activeView, setActiveView] = useState<PopupView>("cleanup");
  const [liveMode, setLiveMode] = useState(false);

  const [authState, setAuthState] = useState<AuthConnectionState>(() =>
    isExtensionRuntime() ? "checking" : "preview"
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [runHistory, setRunHistory] = useState<RunHistoryEntry[]>([]);

  const [clusters, setClusters] = useState<SenderCluster[]>(SAMPLE_SENDERS);
  const [category, setCategory] = useState<MailCategory>("All");
  const [age, setAge] = useState<AgeFilter>("all");
  const [protectStarred, setProtectStarred] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(["github", "linkedin"])
  );

  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<RunningBatchState | null>(null);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    loadRunHistory().then((entries) => {
      if (active) setRunHistory(entries);
    });

    if (inExtension) {
      pingOAuthConnection().then((status) => {
        if (!active) return;
        setAuthState(status.connected ? "connected" : "disconnected");
        if (status.error) setAuthError(status.error);
      });
    }

    return () => {
      active = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [inExtension]);

  function recordRun(entry: Omit<RunHistoryEntry, "id" | "timestampIso">) {
    const fullEntry: RunHistoryEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestampIso: new Date().toISOString(),
    };
    setRunHistory((prev) => {
      const next = appendRunHistory(prev, fullEntry);
      void saveRunHistory(next);
      return next;
    });
  }

  async function handleRefreshAuth() {
    if (!inExtension || authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    const status = await pingOAuthConnection();
    setAuthState(status.connected ? "connected" : "disconnected");
    if (status.error) setAuthError(status.error);
    setAuthBusy(false);
  }

  async function handleConnectOAuth() {
    if (!inExtension || authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const connected = await connectOAuth();
      setAuthState(connected ? "connected" : "disconnected");
    } catch (err: unknown) {
      setAuthState("disconnected");
      setAuthError(err instanceof Error ? err.message : "Google OAuth failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleDisconnectOAuth() {
    if (!inExtension || authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await disconnectOAuth();
      setAuthState("disconnected");
      setLiveMode(false);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "Failed to clear cached token.");
    } finally {
      setAuthBusy(false);
    }
  }

  function handleClearHistory() {
    setRunHistory([]);
    void clearRunHistory();
  }

  const visibleClusters = useMemo(
    () => filterClusters(clusters, category, age),
    [clusters, category, age]
  );

  const selectableVisible = useMemo(
    () => visibleClusters.filter((c) => !c.protectedVip),
    [visibleClusters]
  );

  const selectedClusters = useMemo(
    () =>
      visibleClusters.filter(
        (c) => selectedIds.has(c.id) && c.unreadCount > 0 && !c.protectedVip
      ),
    [visibleClusters, selectedIds]
  );

  const selectedCount = useMemo(
    () => selectedClusters.reduce((sum, c) => sum + c.unreadCount, 0),
    [selectedClusters]
  );

  const selectedSizeMb = useMemo(
    () => selectedClusters.reduce((sum, c) => sum + c.totalSizeMb, 0),
    [selectedClusters]
  );

  const shieldedCount = useMemo(
    () =>
      clusters
        .filter((c) => c.protectedVip && c.unreadCount > 0)
        .reduce((sum, c) => sum + c.unreadCount, 0),
    [clusters]
  );

  const batchPlan = useMemo(() => calculateBatchPlan(selectedCount), [selectedCount]);

  const liveQuery = useMemo(
    () =>
      buildGmailQuery({
        category,
        age,
        protectStarred,
      }),
    [category, age, protectStarred]
  );

  const totalRemainingUnread = useMemo(
    () => clusters.reduce((sum, c) => sum + c.unreadCount, 0),
    [clusters]
  );

  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((c) => selectedIds.has(c.id));

  function toggleSelection(id: string) {
    setConfirming(false);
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

  function toggleSelectAll() {
    setConfirming(false);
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
    setConfirming(false);
    setClusters((prev) =>
      prev.map((c) => (c.id === id ? { ...c, protectedVip: !c.protectedVip } : c))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function cancelRunningPreview() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  async function handleConfirmMarkRead() {
    if (selectedCount === 0 || running !== null) return;
    setConfirming(false);
    setErrorMessage(null);
    setUndoState(null);

    if (liveMode && inExtension) {
      setRunning({
        totalMessages: selectedCount,
        processedMessages: 0,
        currentBatch: 1,
        totalBatches: batchPlan.totalBatches,
      });
      try {
        const result = await runLiveMarkRead(liveQuery);
        const elapsedSec = (result.elapsedMs / 1000).toFixed(1);
        setRunning(null);
        setAuthState("connected");
        setUndoState({
          previousClusters: clusters.map((c) => ({ ...c })),
          clearedCount: result.processedCount,
          elapsedSec,
        });
        recordRun({
          mode: "live",
          query: liveQuery,
          matchedCount: result.matchedCount,
          processedCount: result.processedCount,
          elapsedSec,
          status: "completed",
        });
      } catch (err: unknown) {
        const messageText = err instanceof Error ? err.message : "Gmail API request failed.";
        setRunning(null);
        setErrorMessage(messageText);
        recordRun({
          mode: "live",
          query: liveQuery,
          matchedCount: 0,
          processedCount: 0,
          elapsedSec: "0.0",
          status: "failed",
          error: messageText,
        });
      }
      return;
    }

    const snapshot = clusters.map((c) => ({ ...c }));
    const targetIds = new Set(selectedClusters.map((c) => c.id));
    const total = selectedCount;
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
        setClusters((prev) =>
          prev.map((c) => (targetIds.has(c.id) ? { ...c, unreadCount: 0 } : c))
        );
        setSelectedIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setRunning(null);
        setUndoState({
          previousClusters: snapshot,
          clearedCount: total,
          elapsedSec,
        });
        recordRun({
          mode: "preview",
          query: liveQuery,
          matchedCount: total,
          processedCount: total,
          elapsedSec,
          status: "completed",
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
    setClusters(undoState.previousClusters);
    setUndoState(null);
  }

  function handleResetSample() {
    cancelRunningPreview();
    setConfirming(false);
    setErrorMessage(null);
    setUndoState(null);
    setClusters(SAMPLE_SENDERS);
    setCategory("All");
    setAge("all");
    setProtectStarred(true);
    setSelectedIds(new Set(["github", "linkedin"]));
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground sm:flex sm:items-start sm:justify-center sm:py-6">
        <div className="mx-auto flex w-full min-w-[380px] max-w-[420px] flex-col bg-card sm:w-[400px] sm:rounded-lg sm:border sm:border-border sm:shadow-sm">
          {/* Header */}
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground"
              >
                0
              </div>
              <div>
                <h1 className="text-sm font-semibold leading-tight tracking-tight text-foreground">
                  InboxZero
                </h1>
                <p className="text-[11px] text-muted-foreground">
                  Header-only Gmail cleanup
                </p>
              </div>
            </div>

            {inExtension ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setLiveMode((prev) => !prev);
                }}
                aria-pressed={liveMode}
                className={cn(
                  "rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  liveMode
                    ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                    : "border-border bg-secondary text-muted-foreground hover:text-foreground"
                )}
              >
                {liveMode ? "Live Gmail" : "Preview"}
              </button>
            ) : (
              <Badge variant="accent" className="font-mono">
                Preview
              </Badge>
            )}
          </header>

          {/* View Switcher */}
          <nav
            aria-label="Extension views"
            className="grid grid-cols-2 gap-1 border-b border-border bg-secondary/30 px-4 py-1.5"
          >
            <button
              type="button"
              onClick={() => setActiveView("cleanup")}
              aria-current={activeView === "cleanup" ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeView === "cleanup"
                  ? "border border-border bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Cleanup
            </button>
            <button
              type="button"
              onClick={() => setActiveView("activity")}
              aria-current={activeView === "activity" ? "page" : undefined}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeView === "activity"
                  ? "border border-border bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>Activity &amp; OAuth</span>
              {runHistory.length > 0 && (
                <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-foreground">
                  {formatCount(runHistory.length)}
                </span>
              )}
            </button>
          </nav>

          {activeView === "activity" ? (
            <AccountActivityPanel
              inExtension={inExtension}
              authState={authState}
              authBusy={authBusy}
              authError={authError}
              history={runHistory}
              onRefreshAuth={handleRefreshAuth}
              onConnectOAuth={handleConnectOAuth}
              onDisconnectOAuth={handleDisconnectOAuth}
              onClearHistory={handleClearHistory}
            />
          ) : (
            <>
          {/* Dry-Run KPI Strip */}
          <section className="space-y-2.5 border-b border-border bg-secondary/40 px-4 py-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-border bg-card px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Queued to mark read
                </p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                  {formatCount(selectedCount)}
                </p>
                <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {selectedClusters.length}{" "}
                  {selectedClusters.length === 1 ? "sender" : "senders"} ·{" "}
                  {formatSizeMb(selectedSizeMb)}
                </p>
              </div>

              <div className="rounded-md border border-border bg-card px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Gmail API batches
                </p>
                <p
                  className={cn(
                    "mt-0.5 font-mono text-lg font-semibold tabular-nums",
                    batchPlan.totalBatches > 0 ? "text-[#0F766E]" : "text-foreground"
                  )}
                >
                  {formatCount(batchPlan.totalBatches)}
                </p>
                <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {batchPlan.totalBatches > 0
                    ? `~${batchPlan.estimatedSeconds.toFixed(1)}s · 1,000/call`
                    : "Select senders below"}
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

          {/* Compact Category, Age & Safety Filters */}
          <section className="space-y-2 border-b border-border px-4 py-2.5">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Category filter">
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setConfirming(false);
                      setCategory(cat);
                    }}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1" role="group" aria-label="Age filter">
                {AGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setConfirming(false);
                      setAge(opt.value);
                    }}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      age === opt.value
                        ? "border-foreground/30 bg-foreground text-background"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={protectStarred}
                  onChange={(e) => setProtectStarred(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
                />
                <span>Skip starred</span>
              </label>
            </div>
          </section>

          {/* Sender Cluster List */}
          <section className="flex flex-col">
            <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
              <button
                type="button"
                onClick={toggleSelectAll}
                disabled={selectableVisible.length === 0 || running !== null}
                className="font-medium text-foreground hover:underline disabled:no-underline disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                {allVisibleSelected ? "Clear visible" : `Select visible (${selectableVisible.length})`}
              </button>
              <span className="font-mono tabular-nums">
                {formatCount(shieldedCount)} VIP shielded
              </span>
            </div>

            {visibleClusters.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
                  <Inbox className="h-4 w-4 text-muted-foreground" />
                </div>
                <p className="mt-2.5 text-xs font-semibold text-foreground">
                  {totalRemainingUnread === 0 ? "Inbox Zero reached" : "No senders match filters"}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {totalRemainingUnread === 0
                    ? "All unread sample messages are now marked read."
                    : "Switch back to All categories or Any age."}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={
                    totalRemainingUnread === 0
                      ? handleResetSample
                      : () => {
                          setCategory("All");
                          setAge("all");
                        }
                  }
                >
                  {totalRemainingUnread === 0 ? "Restore sample" : "Clear filters"}
                </Button>
              </div>
            ) : (
              <ul
                className="max-h-[244px] divide-y divide-border overflow-y-auto"
                aria-label="Unread sender clusters"
              >
                {visibleClusters.map((cluster) => {
                  const isSelected = selectedIds.has(cluster.id) && !cluster.protectedVip;
                  return (
                    <li
                      key={cluster.id}
                      onClick={() => !cluster.protectedVip && toggleSelection(cluster.id)}
                      className={cn(
                        "flex items-center justify-between gap-2.5 px-4 py-2.5 transition-colors",
                        cluster.protectedVip
                          ? "bg-secondary/20"
                          : "cursor-pointer hover:bg-secondary/50",
                        isSelected && "bg-[#0F766E]/[0.05]"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={cluster.protectedVip || running !== null}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelection(cluster.id)}
                          aria-label={`Select ${cluster.senderName}`}
                          className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                        />

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-medium text-foreground">
                              {cluster.senderName}
                            </p>
                            {cluster.protectedVip && (
                              <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                                VIP
                              </Badge>
                            )}
                          </div>
                          <p className="truncate font-mono text-[10px] text-muted-foreground">
                            {cluster.senderEmail} · {cluster.oldestDaysAgo}d
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleVipShield(cluster.id);
                          }}
                          disabled={running !== null}
                          title={cluster.protectedVip ? "Remove VIP shield" : "Protect as VIP"}
                          aria-label={
                            cluster.protectedVip
                              ? `Remove VIP shield from ${cluster.senderName}`
                              : `Protect ${cluster.senderName} as VIP`
                          }
                          className={cn(
                            "rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            cluster.protectedVip
                              ? "bg-[#0F766E]/10 text-[#0F766E]"
                              : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                          )}
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </button>

                        <div className="w-16 text-right">
                          <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                            {formatCount(cluster.unreadCount)}
                          </p>
                          <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                            {cluster.totalSizeMb.toFixed(1)} MB
                          </p>
                        </div>
                      </div>
                    </li>
                  );
                })}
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

          {/* Action Dock / Confirmation / Progress / Undo */}
          <footer className="space-y-2.5 border-t border-border bg-card px-4 py-3">
            {running ? (
              <div className="space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    Removing <code className="font-mono">{UNREAD_LABEL}</code> · Batch{" "}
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
                    className="h-full bg-primary"
                    initial={{ width: 0 }}
                    animate={{
                      width: `${Math.min(
                        100,
                        Math.round((running.processedMessages / running.totalMessages) * 100)
                      )}%`,
                    }}
                    transition={{ duration: 0.12, ease: "easeOut" }}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="button" size="sm" variant="ghost" onClick={cancelRunningPreview}>
                    Stop
                  </Button>
                </div>
              </div>
            ) : confirming ? (
              <div className="space-y-2.5 rounded-md border border-border bg-secondary/50 p-2.5">
                {liveMode && inExtension ? (
                  <p className="text-xs leading-relaxed text-foreground">
                    Run <code className="font-mono">{liveQuery}</code> and remove{" "}
                    <code className="font-mono">{UNREAD_LABEL}</code> across matching messages?
                    Nothing is deleted.
                  </p>
                ) : (
                  <p className="text-xs leading-relaxed text-foreground">
                    Remove <code className="font-mono">{UNREAD_LABEL}</code> from{" "}
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCount(selectedCount)}
                    </span>{" "}
                    emails across{" "}
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCount(batchPlan.totalBatches)}
                    </span>{" "}
                    API calls? Nothing is deleted.
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={handleConfirmMarkRead}>
                    Confirm Mark Read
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
                        Marked{" "}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCount(undoState.clearedCount)}
                        </span>{" "}
                        read in <span className="font-mono tabular-nums">{undoState.elapsedSec}s</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleUndo}
                      className="font-medium underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      Undo
                    </button>
                  </div>
                )}

                <Button
                  type="button"
                  className="w-full"
                  disabled={selectedCount === 0}
                  onClick={() => setConfirming(true)}
                >
                  <MailCheck className="h-4 w-4" />
                  {selectedCount > 0
                    ? `Mark ${formatCount(selectedCount)} Read`
                    : "Select senders to clean"}
                </Button>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
              <span>Reads headers and IDs only. Email bodies stay in Gmail.</span>
            </div>
          </footer>
            </>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}

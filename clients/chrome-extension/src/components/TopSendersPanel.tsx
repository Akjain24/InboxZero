import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Inbox,
  MailCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SAMPLE_TOP_SENDERS } from "@/data/sampleTopSenders";
import {
  formatCount,
  formatSizeMb,
  MAX_BATCH_SIZE,
} from "@/lib/batchPlan";
import {
  runLiveBatchModify,
  runLiveTopSendersScan,
} from "@/lib/extensionBridge";
import {
  ACTION_META,
  buildTopSendersQuery,
  getCountForAction,
  rankTopSenders,
  SCOPE_QUERY,
  summarizeSenderSelection,
  type ScanScope,
  type SenderCleanAction,
  type SenderLeaderboardEntry,
} from "@/lib/topSendersPlan";
import { cn } from "@/lib/utils";

const SCOPES: Array<{ value: ScanScope; label: string }> = [
  { value: "is:unread", label: "Unread" },
  { value: "in:inbox", label: "Inbox" },
  { value: "all", label: "All mail" },
];

const ACTIONS: SenderCleanAction[] = ["MARK_READ", "ARCHIVE", "TRASH"];

interface TopSendersPanelProps {
  inExtension: boolean;
  liveMode: boolean;
}

interface RunningState {
  label: string;
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
}

interface ResultState {
  previousSenders: SenderLeaderboardEntry[] | null;
  action: SenderCleanAction;
  processedCount: number;
  elapsedSec: string;
}

export function TopSendersPanel({ inExtension, liveMode }: TopSendersPanelProps) {
  const [previewSenders, setPreviewSenders] =
    useState<SenderLeaderboardEntry[]>(SAMPLE_TOP_SENDERS);
  const [liveSenders, setLiveSenders] = useState<SenderLeaderboardEntry[]>([]);
  const [scope, setScope] = useState<ScanScope>("is:unread");
  const [action, setAction] = useState<SenderCleanAction>("MARK_READ");
  const [search, setSearch] = useState("");
  const [protectStarred, setProtectStarred] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(["amazon", "medium"])
  );

  const [scanning, setScanning] = useState(false);
  const [liveScanMeta, setLiveScanMeta] = useState<{
    scannedCount: number;
    query: string;
  } | null>(null);

  const [confirming, setConfirming] = useState(false);
  const [ackTrash, setAckTrash] = useState(false);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [resultState, setResultState] = useState<ResultState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const isLive = inExtension && liveMode;
  const activeSenders = isLive ? liveSenders : previewSenders;
  const setActiveSenders = isLive ? setLiveSenders : setPreviewSenders;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const rankedSenders = useMemo(
    () => rankTopSenders(activeSenders, scope, search),
    [activeSenders, scope, search]
  );

  const selectableVisible = useMemo(
    () => rankedSenders.filter((s) => !s.protectedVip),
    [rankedSenders]
  );

  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((s) => selectedIds.has(s.id));

  const selectedVisible = useMemo(
    () =>
      rankedSenders.filter(
        (s) =>
          selectedIds.has(s.id) &&
          !s.protectedVip &&
          (isLive ? s.activeCount > 0 : getCountForAction(s, action) > 0)
      ),
    [rankedSenders, selectedIds, isLive, action]
  );

  const summary = useMemo(
    () => summarizeSenderSelection(rankedSenders, selectedIds, action),
    [rankedSenders, selectedIds, action]
  );

  const liveQuery = useMemo(
    () =>
      buildTopSendersQuery({
        senderEmails: selectedVisible.map((s) => s.email),
        action,
        protectStarred,
      }),
    [selectedVisible, action, protectStarred]
  );

  function clearPrompts() {
    setConfirming(false);
    setAckTrash(false);
    setErrorMessage(null);
  }

  function cancelRunning() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  function toggleSelection(id: string) {
    clearPrompts();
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
    clearPrompts();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        selectableVisible.forEach((s) => next.delete(s.id));
      } else {
        selectableVisible.forEach((s) => next.add(s.id));
      }
      return next;
    });
  }

  function toggleVipShield(id: string) {
    clearPrompts();
    setActiveSenders((prev) =>
      prev.map((s) => (s.id === id ? { ...s, protectedVip: !s.protectedVip } : s))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  async function handleLiveScan() {
    if (!isLive || scanning || running !== null) return;
    clearPrompts();
    setResultState(null);
    setScanning(true);

    const scopeQuery = SCOPE_QUERY[scope];
    try {
      const scan = await runLiveTopSendersScan(scopeQuery, 200, 10);
      setLiveSenders(scan.senders);
      setSelectedIds(new Set());
      setLiveScanMeta({ scannedCount: scan.scannedCount, query: scan.query });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to scan top senders."
      );
    } finally {
      setScanning(false);
    }
  }

  function handleResetPreview() {
    cancelRunning();
    clearPrompts();
    setResultState(null);
    setLiveScanMeta(null);
    setPreviewSenders(SAMPLE_TOP_SENDERS);
    setScope("is:unread");
    setAction("MARK_READ");
    setSearch("");
    setProtectStarred(true);
    setSelectedIds(new Set(["amazon", "medium"]));
  }

  async function handleConfirmExecute() {
    if (running !== null || !liveQuery) return;
    if (action === "TRASH" && !ackTrash) return;

    const meta = ACTION_META[action];
    setConfirming(false);
    setAckTrash(false);
    setErrorMessage(null);
    setResultState(null);

    if (isLive) {
      setRunning({
        label: meta.shortLabel,
        totalMessages: Math.max(1, summary.affectedMessages),
        processedMessages: 0,
        currentBatch: 1,
        totalBatches: Math.max(1, summary.batchPlan.totalBatches),
      });
      try {
        const res = await runLiveBatchModify(
          liveQuery,
          meta.addLabels,
          meta.removeLabels
        );
        setRunning(null);
        setResultState({
          previousSenders: null,
          action,
          processedCount: res.processedCount,
          elapsedSec: (res.elapsedMs / 1000).toFixed(1),
        });
      } catch (err: unknown) {
        setRunning(null);
        setErrorMessage(
          err instanceof Error ? err.message : "Gmail API request failed."
        );
      }
      return;
    }

    if (summary.affectedMessages === 0) return;

    const snapshot = previewSenders.map((s) => ({ ...s }));
    const targetIds = new Set(selectedVisible.map((s) => s.id));
    const total = summary.affectedMessages;
    const totalBatches = summary.batchPlan.totalBatches;
    const startedAt = performance.now();

    let batch = 1;
    let processed = 0;

    setRunning({
      label: meta.shortLabel,
      totalMessages: total,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches,
    });

    const step = () => {
      const chunk = Math.min(MAX_BATCH_SIZE, total - processed);
      processed += chunk;

      setRunning({
        label: meta.shortLabel,
        totalMessages: total,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches,
      });

      if (batch >= totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setPreviewSenders((prev) =>
          prev.map((s) => {
            if (!targetIds.has(s.id) || s.protectedVip) return s;
            if (action === "MARK_READ") return { ...s, unreadCount: 0 };
            if (action === "ARCHIVE") return { ...s, inboxCount: 0 };
            return { ...s, totalCount: 0, unreadCount: 0, inboxCount: 0, totalSizeMb: 0 };
          })
        );
        setSelectedIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setRunning(null);
        setResultState({
          previousSenders: snapshot,
          action,
          processedCount: total,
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
    if (!resultState?.previousSenders) return;
    setPreviewSenders(resultState.previousSenders);
    setResultState(null);
  }

  const ActionIcon =
    action === "MARK_READ" ? MailCheck : action === "ARCHIVE" ? Archive : Trash2;
  const canStart =
    !scanning &&
    running === null &&
    selectedVisible.length > 0 &&
    liveQuery.length > 0;

  return (
    <>
      {/* Dry-Run KPI Strip */}
      <section className="space-y-2.5 border-b border-border bg-secondary/40 px-4 py-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Queued ({ACTION_META[action].shortLabel})
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCount(summary.affectedMessages)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {summary.selectedSendersCount}{" "}
              {summary.selectedSendersCount === 1 ? "sender" : "senders"} ·{" "}
              {formatSizeMb(summary.affectedSizeMb)}
            </p>
          </div>

          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Gmail API batches
            </p>
            <p
              className={cn(
                "mt-0.5 font-mono text-lg font-semibold tabular-nums",
                summary.batchPlan.totalBatches > 0 ? "text-[#0F766E]" : "text-foreground"
              )}
            >
              {formatCount(summary.batchPlan.totalBatches)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {summary.batchPlan.totalBatches > 0
                ? `~${summary.batchPlan.estimatedSeconds.toFixed(1)}s · 1,000/call`
                : "Select senders below"}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
          <code
            className="truncate font-mono text-[11px] text-foreground"
            title={liveQuery || "Select senders below"}
          >
            {liveQuery || "Select senders to build query"}
          </code>
          {isLive ? (
            <button
              type="button"
              onClick={handleLiveScan}
              disabled={scanning || running !== null}
              aria-label="Scan inbox for top senders"
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-secondary/80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw className={cn("h-3 w-3", scanning && "animate-spin")} />
              <span>{scanning ? "Scanning" : "Scan"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleResetPreview}
              title="Reset preview data"
              aria-label="Reset preview data"
              className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {isLive && liveScanMeta && (
          <p className="font-mono text-[10px] text-muted-foreground">
            Scanned {formatCount(liveScanMeta.scannedCount)} headers for{" "}
            <code>{liveScanMeta.query}</code>. Actions run across all matching mail.
          </p>
        )}
      </section>

      {/* Scope, Action & Filter Controls */}
      <section className="space-y-2 border-b border-border px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Scan scope">
            {SCOPES.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => {
                  clearPrompts();
                  setScope(item.value);
                }}
                className={cn(
                  "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  scope === item.value
                    ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Cleanup action">
            {ACTIONS.map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => {
                  clearPrompts();
                  setAction(act);
                }}
                className={cn(
                  "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  action === act
                    ? act === "TRASH"
                      ? "border-[#B91C1C]/40 bg-[#B91C1C]/10 text-[#991B1B]"
                      : "border-foreground/30 bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {ACTION_META[act].shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter senders..."
              aria-label="Filter top senders"
              className="h-7 w-full rounded-md border border-border bg-card pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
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

      {/* Ranked Leaderboard */}
      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={toggleSelectAll}
            disabled={selectableVisible.length === 0 || running !== null || scanning}
            className="rounded font-medium text-foreground hover:underline disabled:no-underline disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {allVisibleSelected
              ? "Clear visible"
              : `Select visible (${selectableVisible.length})`}
          </button>
          <span className="font-mono tabular-nums">
            {formatCount(summary.protectedCount)} VIP shielded
          </span>
        </div>

        {rankedSenders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <Inbox className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">
              {activeSenders.length === 0 ? "No senders scanned yet" : "No senders match filter"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {isLive
                ? "Click Scan above to inspect recent headers."
                : "Clear your search filter or restore sample data."}
            </p>
            {!isLive && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={search ? () => setSearch("") : handleResetPreview}
              >
                {search ? "Clear search" : "Restore sample"}
              </Button>
            )}
          </div>
        ) : (
          <ul
            className="max-h-[244px] divide-y divide-border overflow-y-auto"
            aria-label="Top senders leaderboard"
          >
            {rankedSenders.map((sender) => {
              const isSelected = selectedIds.has(sender.id) && !sender.protectedVip;
              return (
                <li
                  key={sender.id}
                  onClick={() => !sender.protectedVip && toggleSelection(sender.id)}
                  className={cn(
                    "flex items-center justify-between gap-2.5 px-4 py-2.5 transition-colors",
                    sender.protectedVip
                      ? "bg-secondary/20"
                      : "cursor-pointer hover:bg-secondary/50",
                    isSelected && "bg-[#0F766E]/[0.05]"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={sender.protectedVip || running !== null || scanning}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelection(sender.id)}
                      aria-label={`Select ${sender.displayName}`}
                      className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                    />

                    <span className="w-5 shrink-0 font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                      #{sender.rank}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium text-foreground">
                          {sender.displayName}
                        </p>
                        {sender.protectedVip && (
                          <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                            VIP
                          </Badge>
                        )}
                      </div>
                      <p className="truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                        {sender.email} · {sender.sharePercent.toFixed(1)}%
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleVipShield(sender.id);
                      }}
                      disabled={running !== null || scanning}
                      title={
                        sender.protectedVip
                          ? "Remove VIP shield"
                          : "Protect sender as VIP"
                      }
                      aria-label={
                        sender.protectedVip
                          ? `Remove VIP shield from ${sender.displayName}`
                          : `Protect ${sender.displayName} as VIP`
                      }
                      className={cn(
                        "rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        sender.protectedVip
                          ? "bg-[#0F766E]/10 text-[#0F766E]"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      <Shield className="h-3.5 w-3.5" />
                    </button>

                    <div className="w-16 text-right">
                      <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {formatCount(sender.activeCount)}
                      </p>
                      <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {formatSizeMb(sender.totalSizeMb)}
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

      {/* Action Dock */}
      <div className="space-y-2.5 border-t border-border bg-card px-4 pt-3">
        {running ? (
          <div className="space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {running.label} · Batch{" "}
                <span className="font-mono tabular-nums">
                  {running.currentBatch}/{running.totalBatches}
                </span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {formatCount(running.processedMessages)} /{" "}
                {formatCount(running.totalMessages)}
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
            {!isLive && (
              <div className="flex justify-end">
                <Button type="button" size="sm" variant="ghost" onClick={cancelRunning}>
                  Stop
                </Button>
              </div>
            )}
          </div>
        ) : confirming ? (
          <div className="space-y-2.5 rounded-md border border-border bg-secondary/50 p-2.5">
            <p className="text-xs leading-relaxed text-foreground">
              {isLive ? (
                <>
                  Run <code className="font-mono">{liveQuery}</code> and apply{" "}
                  <span className="font-semibold">{ACTION_META[action].buttonVerb}</span>?
                </>
              ) : (
                <>
                  Apply{" "}
                  <span className="font-semibold">{ACTION_META[action].buttonVerb}</span>{" "}
                  to{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(summary.affectedMessages)}
                  </span>{" "}
                  emails across{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(summary.batchPlan.totalBatches)}
                  </span>{" "}
                  API calls?
                </>
              )}{" "}
              {action === "TRASH"
                ? "Messages move to Trash and remain recoverable for 30 days."
                : "Nothing is deleted."}
            </p>

            {action === "TRASH" && (
              <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#991B1B]">
                <input
                  type="checkbox"
                  checked={ackTrash}
                  onChange={(e) => setAckTrash(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-[#B91C1C]"
                />
                <span>Confirm moving selected senders&apos; mail to Trash</span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setConfirming(false);
                  setAckTrash(false);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={action === "TRASH" && !ackTrash}
                onClick={handleConfirmExecute}
                className={cn(
                  action === "TRASH" && "bg-[#B91C1C] text-white hover:bg-[#991B1B]"
                )}
              >
                Confirm {ACTION_META[action].buttonVerb}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {resultState && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#15803D]/30 bg-[#15803D]/10 px-2.5 py-1.5 text-xs text-[#166534]">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {ACTION_META[resultState.action].shortLabel}:{" "}
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCount(resultState.processedCount)}
                    </span>{" "}
                    in <span className="font-mono tabular-nums">{resultState.elapsedSec}s</span>
                  </span>
                </div>
                {resultState.previousSenders && (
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
                action === "TRASH" &&
                  canStart &&
                  "bg-[#B91C1C] text-white hover:bg-[#991B1B]"
              )}
              disabled={!canStart}
              onClick={() => setConfirming(true)}
            >
              <ActionIcon className="h-4 w-4" />
              {selectedVisible.length > 0
                ? `${ACTION_META[action].buttonVerb} (${formatCount(summary.affectedMessages)})`
                : "Select senders to clean"}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

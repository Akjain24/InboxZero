import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  CheckCircle2,
  Inbox,
  MailCheck,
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
import { INITIAL_TOP_SENDERS } from "@/data/sampleTopSenders";
import {
  ACTION_META,
  buildSenderActionQuery,
  calculateBatchPlan,
  formatCount,
  formatSizeMb,
  getCountForAction,
  GMAIL_MODIFY_SCOPE,
  rankTopSenders,
  summarizeSenderSelection,
  type RankedSender,
  type ScanScope,
  type SenderCleanAction,
  type SenderLeaderboardEntry,
} from "@/lib/topSendersPlan";
import { cn } from "@/lib/utils";

const SCOPE_OPTIONS: Array<{ value: ScanScope; label: string; queryLabel: string }> = [
  { value: "is:unread", label: "Unread", queryLabel: "is:unread" },
  { value: "in:inbox", label: "In Inbox", queryLabel: "in:inbox" },
  { value: "all", label: "All mail", queryLabel: "in:anywhere" },
];

const ACTION_OPTIONS: Array<{ value: SenderCleanAction; label: string }> = [
  { value: "MARK_READ", label: "Mark Read" },
  { value: "ARCHIVE", label: "Archive" },
  { value: "TRASH", label: "Move to Trash" },
];

interface UndoSnapshot {
  senders: SenderLeaderboardEntry[];
  action: SenderCleanAction;
  processedCount: number;
  senderCount: number;
}

export function TopSendersLeaderboard() {
  const [senders, setSenders] = useState<SenderLeaderboardEntry[]>(INITIAL_TOP_SENDERS);
  const [scope, setScope] = useState<ScanScope>("is:unread");
  const [action, setAction] = useState<SenderCleanAction>("MARK_READ");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(["amazon", "medium"])
  );
  const [focusedId, setFocusedId] = useState<string>("github");
  const [confirmTargetIds, setConfirmTargetIds] = useState<string[] | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const rankedSenders = useMemo(
    () => rankTopSenders(senders, scope, search),
    [senders, scope, search]
  );

  const activeFocused =
    rankedSenders.find((s) => s.id === focusedId) ?? rankedSenders[0] ?? null;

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

      if (rankedSenders.length === 0 || confirmTargetIds !== null) {
        return;
      }

      const currentIndex = rankedSenders.findIndex((s) => s.id === activeFocused?.id);
      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = Math.min(rankedSenders.length - 1, Math.max(0, currentIndex + 1));
        setFocusedId(rankedSenders[nextIndex].id);
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        const prevIndex = Math.max(0, currentIndex - 1);
        setFocusedId(rankedSenders[prevIndex].id);
      } else if ((event.key === "x" || event.key === "X") && activeFocused) {
        event.preventDefault();
        if (!activeFocused.protectedVip) {
          toggleSelection(activeFocused.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rankedSenders, activeFocused, confirmTargetIds]);

  const summary = useMemo(
    () => summarizeSenderSelection(senders, selectedIds, action),
    [senders, selectedIds, action]
  );

  const topOne = rankedSenders[0] ?? null;
  const selectableVisible = rankedSenders.filter((s) => !s.protectedVip);
  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((s) => selectedIds.has(s.id));

  const scopeQuery = SCOPE_OPTIONS.find((opt) => opt.value === scope)?.queryLabel ?? "is:unread";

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
        selectableVisible.forEach((s) => next.delete(s.id));
      } else {
        selectableVisible.forEach((s) => next.add(s.id));
      }
      return next;
    });
  }

  function toggleVipShield(id: string) {
    setSenders((prev) =>
      prev.map((s) => (s.id === id ? { ...s, protectedVip: !s.protectedVip } : s))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function applyActionToSenders(targetIds: string[]) {
    setConfirmTargetIds(null);
    const targets = senders.filter(
      (s) =>
        targetIds.includes(s.id) &&
        !s.protectedVip &&
        getCountForAction(s, action) > 0
    );
    if (targets.length === 0) return;

    const snapshot = senders.map((s) => ({ ...s }));
    const processedCount = targets.reduce(
      (sum, s) => sum + getCountForAction(s, action),
      0
    );

    setSenders((prev) =>
      prev.map((s) => {
        if (!targetIds.includes(s.id) || s.protectedVip) return s;
        if (action === "MARK_READ") {
          return { ...s, unreadCount: 0 };
        }
        if (action === "ARCHIVE") {
          return { ...s, inboxCount: 0 };
        }
        return { ...s, totalCount: 0, unreadCount: 0, inboxCount: 0, totalSizeMb: 0 };
      })
    );

    setSelectedIds((prev) => {
      const next = new Set(prev);
      targetIds.forEach((id) => next.delete(id));
      return next;
    });

    setUndoSnapshot({
      senders: snapshot,
      action,
      processedCount,
      senderCount: targets.length,
    });
  }

  function handleUndo() {
    if (!undoSnapshot) return;
    setSenders(undoSnapshot.senders);
    setUndoSnapshot(null);
  }

  function handleResetSample() {
    setConfirmTargetIds(null);
    setUndoSnapshot(null);
    setSenders(INITIAL_TOP_SENDERS);
    setScope("is:unread");
    setAction("MARK_READ");
    setSearch("");
    setSelectedIds(new Set(["amazon", "medium"]));
    setFocusedId("github");
  }

  const confirmTargets = useMemo(() => {
    if (!confirmTargetIds) return [];
    return senders.filter(
      (s) =>
        confirmTargetIds.includes(s.id) &&
        !s.protectedVip &&
        getCountForAction(s, action) > 0
    );
  }, [senders, confirmTargetIds, action]);

  const confirmMessageCount = confirmTargets.reduce(
    (sum, s) => sum + getCountForAction(s, action),
    0
  );
  const confirmPlan = calculateBatchPlan(confirmMessageCount);
  const actionMeta = ACTION_META[action];

  return (
    <div className="space-y-5 pb-24">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Ranked senders"
          value={formatCount(rankedSenders.length)}
          subtext={`Matching ${scopeQuery}`}
        />
        <KpiCard
          label="Top #1 sender"
          value={topOne ? `${topOne.sharePercent}%` : "0%"}
          subtext={topOne ? `${topOne.displayName} (${formatCount(topOne.activeCount)})` : "None"}
        />
        <KpiCard
          label={`Queued (${actionMeta.shortLabel})`}
          value={formatCount(summary.affectedMessages)}
          subtext={`${summary.selectedSendersCount} sender${
            summary.selectedSendersCount === 1 ? "" : "s"
          } · ${formatSizeMb(summary.affectedSizeMb)}`}
          accent={summary.affectedMessages > 0}
        />
        <KpiCard
          label="Gmail API batches"
          value={formatCount(summary.batchPlan.totalBatches)}
          subtext={
            summary.batchPlan.totalBatches > 0
              ? `~${summary.batchPlan.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "Select senders below"
          }
        />
      </div>

      {/* Undo Completion Banner */}
      <AnimatePresence>
        {undoSnapshot && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#15803D]/30 bg-[#15803D]/10 px-4 py-3 text-sm text-[#14532D]"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
              <span>
                Applied <strong>{ACTION_META[undoSnapshot.action].shortLabel}</strong> to{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatCount(undoSnapshot.processedCount)}
                </span>{" "}
                messages across{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {undoSnapshot.senderCount}
                </span>{" "}
                sender{undoSnapshot.senderCount === 1 ? "" : "s"}.
              </span>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleUndo}>
              Undo
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter & Action Toolbar */}
      <Card className="p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sender or email..."
              aria-label="Filter sender or email"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-12 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Leaderboard scope">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setScope(opt.value)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    scope === opt.value
                      ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="hidden h-4 w-px bg-border sm:block" />

            <div className="flex items-center gap-1" role="group" aria-label="Bulk sender action">
              {ACTION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAction(opt.value)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    action === opt.value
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
            <span className="shrink-0 font-medium text-muted-foreground">Scan query:</span>
            <code className="rounded bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground">
              {scopeQuery}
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

      {/* Master-Detail Split View */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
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
              <span>Select visible ({selectableVisible.length})</span>
            </label>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {summary.protectedCount} VIP shielded
            </span>
          </div>

          {rankedSenders.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <Inbox className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No senders match this scope
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Switch to All mail, clear your search filter, or restore sample data.
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setScope("all");
                    setSearch("");
                  }}
                >
                  Show all mail
                </Button>
                <Button type="button" size="sm" onClick={handleResetSample}>
                  Restore sample
                </Button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Top senders leaderboard">
              {rankedSenders.map((sender) => {
                const isSelected = selectedIds.has(sender.id) && !sender.protectedVip;
                const isFocused = activeFocused?.id === sender.id;

                return (
                  <li
                    key={sender.id}
                    onClick={() => setFocusedId(sender.id)}
                    className={cn(
                      "group flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors",
                      isFocused ? "bg-secondary/70" : "hover:bg-secondary/40",
                      isSelected && "bg-[#0F766E]/[0.04]"
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={sender.protectedVip}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelection(sender.id)}
                        aria-label={`Select ${sender.displayName}`}
                        className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                      />

                      <span className="w-7 shrink-0 font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                        #{sender.rank}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {sender.displayName}
                          </span>
                          <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                            {sender.category}
                          </Badge>
                          {sender.protectedVip && (
                            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                              VIP
                            </Badge>
                          )}
                        </div>

                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                          {sender.email}
                        </p>

                        {/* Share bar */}
                        <div className="mt-1.5 h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full bg-[#0F766E]"
                            style={{ width: `${Math.min(100, Math.max(4, sender.sharePercent))}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleVipShield(sender.id);
                        }}
                        title={sender.protectedVip ? "Remove VIP shield" : "Protect as VIP"}
                        aria-label={
                          sender.protectedVip
                            ? `Remove VIP shield from ${sender.displayName}`
                            : `Protect ${sender.displayName} as VIP`
                        }
                        className={cn(
                          "rounded-md p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          sender.protectedVip
                            ? "bg-[#0F766E]/10 text-[#0F766E]"
                            : "text-muted-foreground opacity-60 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                        )}
                      >
                        <Shield className="h-4 w-4" />
                      </button>

                      <div className="w-20 text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatCount(sender.activeCount)}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {sender.sharePercent}% share
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right: Sender Inspector */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          {activeFocused ? (
            <SenderInspector
              sender={activeFocused}
              action={action}
              onToggleVip={() => toggleVipShield(activeFocused.id)}
              onCleanSingle={() => setConfirmTargetIds([activeFocused.id])}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-foreground">No sender selected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a sender on the left to inspect its query and message counts.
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
            Modeled on <code className="font-mono text-foreground">TopSendersService</code>.
            Counts <code className="font-mono text-foreground">From</code> headers only (
            <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>).
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">1,000 IDs / batchModify</span>
      </div>

      {/* Floating Bottom Action Dock */}
      <AnimatePresence>
        {summary.affectedMessages > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="fixed bottom-5 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-lg border border-[#1E293B] bg-[#0F172A] px-4 py-3 text-white shadow-xl"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs">
                <p className="font-medium text-white">
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCount(summary.affectedMessages)}
                  </span>{" "}
                  messages across{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {summary.selectedSendersCount}
                  </span>{" "}
                  sender{summary.selectedSendersCount === 1 ? "" : "s"}
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                  {actionMeta.label} · {summary.batchPlan.totalBatches} API batch
                  {summary.batchPlan.totalBatches === 1 ? "" : "es"}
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
                  variant={action === "TRASH" ? "destructive" : "default"}
                  onClick={() =>
                    setConfirmTargetIds(
                      senders
                        .filter(
                          (s) =>
                            selectedIds.has(s.id) &&
                            !s.protectedVip &&
                            getCountForAction(s, action) > 0
                        )
                        .map((s) => s.id)
                    )
                  }
                >
                  <ActionIcon action={action} className="h-3.5 w-3.5" />
                  {actionMeta.shortLabel}
                </Button>
              </div>
            </div>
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
          <DialogTitle>
            {actionMeta.shortLabel} for {confirmTargets.length} sender
            {confirmTargets.length === 1 ? "" : "s"}?
          </DialogTitle>
          <DialogDescription>
            This runs <code className="font-mono text-xs text-foreground">{actionMeta.label}</code>{" "}
            across{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatCount(confirmMessageCount)}
            </span>{" "}
            messages in{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {confirmPlan.totalBatches}
            </span>{" "}
            API call{confirmPlan.totalBatches === 1 ? "" : "s"}.
          </DialogDescription>

          <ul className="mt-4 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-border bg-secondary/40 p-3 text-xs">
            {confirmTargets.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-[11px] text-foreground">
                  {buildSenderActionQuery(s.email, action)}
                </code>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {formatCount(getCountForAction(s, action))}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmTargetIds(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={action === "TRASH" ? "destructive" : "default"}
              disabled={confirmTargets.length === 0}
              onClick={() => confirmTargetIds && applyActionToSenders(confirmTargetIds)}
            >
              Confirm {actionMeta.shortLabel}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActionIcon({
  action,
  className,
}: {
  action: SenderCleanAction;
  className?: string;
}) {
  if (action === "ARCHIVE") return <Archive className={className} />;
  if (action === "TRASH") return <Trash2 className={className} />;
  return <MailCheck className={className} />;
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
      <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted-foreground">
        {subtext}
      </p>
    </Card>
  );
}

function SenderInspector({
  sender,
  action,
  onToggleVip,
  onCleanSingle,
}: {
  sender: RankedSender;
  action: SenderCleanAction;
  onToggleVip: () => void;
  onCleanSingle: () => void;
}) {
  const targetCount = getCountForAction(sender, action);
  const query = buildSenderActionQuery(sender.email, action);
  const actionMeta = ACTION_META[action];

  return (
    <div className="flex h-full flex-col justify-between space-y-5">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#0F766E]">
                #{sender.rank}
              </span>
              <h2 className="truncate text-base font-semibold text-foreground">
                {sender.displayName}
              </h2>
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {sender.email}
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            variant={sender.protectedVip ? "secondary" : "outline"}
            onClick={onToggleVip}
          >
            <Shield className="h-3.5 w-3.5" />
            {sender.protectedVip ? "VIP Protected" : "Protect VIP"}
          </Button>
        </div>

        <div className="space-y-2 rounded-md border border-border bg-secondary/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>Latest sample header</span>
            <span className="font-mono tabular-nums">{sender.latestDate}</span>
          </div>
          <p className="text-sm font-medium text-foreground">{sender.sampleSubject}</p>
          <div className="pt-1">
            <p className="text-[11px] text-muted-foreground">Target query</p>
            <code className="mt-0.5 block truncate rounded bg-card px-2 py-1 font-mono text-[11px] text-foreground">
              {query}
            </code>
          </div>
        </div>

        <dl className="grid grid-cols-3 gap-2.5 rounded-md border border-border bg-card p-3 text-xs">
          <div>
            <dt className="text-muted-foreground">Unread</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {formatCount(sender.unreadCount)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">In Inbox</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {formatCount(sender.inboxCount)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Storage</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {formatSizeMb(sender.totalSizeMb)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-border pt-4">
        <Button
          type="button"
          variant={action === "TRASH" ? "destructive" : "default"}
          className="w-full"
          disabled={sender.protectedVip || targetCount === 0}
          onClick={onCleanSingle}
        >
          <ActionIcon action={action} className="h-4 w-4" />
          {sender.protectedVip
            ? "Protected by VIP Shield"
            : targetCount === 0
              ? `No messages for ${actionMeta.shortLabel}`
              : `${actionMeta.shortLabel} (${formatCount(targetCount)})`}
        </Button>
      </div>
    </div>
  );
}

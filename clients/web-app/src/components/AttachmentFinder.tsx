import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Inbox,
  Paperclip,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Star,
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
import { INITIAL_HEAVY_ATTACHMENTS } from "@/data/sampleAttachments";
import {
  buildAttachmentQuery,
  calculateAttachmentBatchPlan,
  filterAttachmentEmails,
  formatCount,
  formatSizeMb,
  GMAIL_MODIFY_SCOPE,
  summarizeAttachmentSelection,
  type AttachmentKind,
  type HeavyAttachmentEmail,
  type SizeThreshold,
} from "@/lib/attachmentPlan";
import { cn } from "@/lib/utils";

const THRESHOLDS: Array<{ value: SizeThreshold; label: string }> = [
  { value: "5M", label: "> 5 MB" },
  { value: "10M", label: "> 10 MB" },
  { value: "25M", label: "> 25 MB" },
];

const KINDS: AttachmentKind[] = ["All", "PDF", "Video", "Archive", "Deck"];

interface UndoSnapshot {
  items: HeavyAttachmentEmail[];
  movedCount: number;
  freedMb: number;
}

export function AttachmentFinder() {
  const [items, setItems] = useState<HeavyAttachmentEmail[]>(INITIAL_HEAVY_ATTACHMENTS);
  const [threshold, setThreshold] = useState<SizeThreshold>("5M");
  const [kind, setKind] = useState<AttachmentKind>("All");
  const [excludeStarred, setExcludeStarred] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(["att-demo-video", "att-ci-bundle"])
  );
  const [focusedId, setFocusedId] = useState<string>("att-demo-video");
  const [confirmTargetIds, setConfirmTargetIds] = useState<string[] | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleItems = useMemo(
    () => filterAttachmentEmails(items, threshold, kind, excludeStarred, search),
    [items, threshold, kind, excludeStarred, search]
  );

  const activeFocused =
    visibleItems.find((item) => item.id === focusedId) ?? visibleItems[0] ?? null;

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

      if (visibleItems.length === 0 || confirmTargetIds !== null) {
        return;
      }

      const currentIndex = visibleItems.findIndex((i) => i.id === activeFocused?.id);
      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = Math.min(visibleItems.length - 1, Math.max(0, currentIndex + 1));
        setFocusedId(visibleItems[nextIndex].id);
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        const prevIndex = Math.max(0, currentIndex - 1);
        setFocusedId(visibleItems[prevIndex].id);
      } else if ((event.key === "x" || event.key === "X") && activeFocused) {
        event.preventDefault();
        if (!activeFocused.protectedKeep) {
          toggleSelection(activeFocused.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleItems, activeFocused, confirmTargetIds]);

  const summary = useMemo(
    () => summarizeAttachmentSelection(items, selectedIds),
    [items, selectedIds]
  );

  const liveQuery = useMemo(
    () => buildAttachmentQuery({ threshold, kind, excludeStarred, search }),
    [threshold, kind, excludeStarred, search]
  );

  const selectableVisible = visibleItems.filter((i) => !i.protectedKeep);
  const allVisibleSelected =
    selectableVisible.length > 0 &&
    selectableVisible.every((i) => selectedIds.has(i.id));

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
        selectableVisible.forEach((i) => next.delete(i.id));
      } else {
        selectableVisible.forEach((i) => next.add(i.id));
      }
      return next;
    });
  }

  function toggleProtect(id: string) {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, protectedKeep: !i.protectedKeep } : i))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function moveToTrash(targetIds: string[]) {
    setConfirmTargetIds(null);
    const targets = items.filter(
      (i) => targetIds.includes(i.id) && !i.trashed && !i.protectedKeep
    );
    if (targets.length === 0) return;

    const snapshot = items.map((i) => ({ ...i }));
    const freedMb = targets.reduce((sum, i) => sum + i.sizeMb, 0);

    setItems((prev) =>
      prev.map((i) => (targetIds.includes(i.id) ? { ...i, trashed: true } : i))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      targetIds.forEach((id) => next.delete(id));
      return next;
    });
    setUndoSnapshot({
      items: snapshot,
      movedCount: targets.length,
      freedMb,
    });
  }

  function handleUndo() {
    if (!undoSnapshot) return;
    setItems(undoSnapshot.items);
    setUndoSnapshot(null);
  }

  function handleResetSample() {
    setConfirmTargetIds(null);
    setUndoSnapshot(null);
    setItems(INITIAL_HEAVY_ATTACHMENTS);
    setThreshold("5M");
    setKind("All");
    setExcludeStarred(true);
    setSearch("");
    setSelectedIds(new Set(["att-demo-video", "att-ci-bundle"]));
    setFocusedId("att-demo-video");
  }

  const confirmItems = useMemo(() => {
    if (!confirmTargetIds) return [];
    return items.filter(
      (i) => confirmTargetIds.includes(i.id) && !i.trashed && !i.protectedKeep
    );
  }, [items, confirmTargetIds]);

  const confirmSizeMb = confirmItems.reduce((sum, i) => sum + i.sizeMb, 0);
  const confirmPlan = calculateAttachmentBatchPlan(confirmItems.length);

  return (
    <div className="space-y-5 pb-24">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Heavy emails found"
          value={formatCount(summary.activeCount)}
          subtext={`${formatSizeMb(summary.totalAvailableMb)} total`}
        />
        <KpiCard
          label="Queued for Trash"
          value={formatCount(summary.selectedCount)}
          subtext={
            summary.selectedCount > 0
              ? `${formatSizeMb(summary.selectedSizeMb)} recoverable`
              : "Select emails below"
          }
          accent={summary.selectedCount > 0}
        />
        <KpiCard
          label="Gmail API batches"
          value={formatCount(summary.batchPlan.totalBatches)}
          subtext={
            summary.batchPlan.totalBatches > 0
              ? `~${summary.batchPlan.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "No pending calls"
          }
        />
        <KpiCard
          label="Kept safe"
          value={formatCount(summary.protectedCount)}
          subtext="Excluded from Trash queue"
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
                Moved{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatCount(undoSnapshot.movedCount)}
                </span>{" "}
                heavy email{undoSnapshot.movedCount === 1 ? "" : "s"} (
                <span className="font-mono font-semibold tabular-nums">
                  {formatSizeMb(undoSnapshot.freedMb)}
                </span>
                ) to Gmail Trash. Empty Trash to reclaim quota immediately.
              </span>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleUndo}>
              Undo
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
              placeholder="Filter sender, subject, or file..."
              aria-label="Filter sender, subject, or filename"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-12 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Minimum size">
              {THRESHOLDS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setThreshold(t.value)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    threshold === t.value
                      ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="hidden h-4 w-px bg-border sm:block" />

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="File type">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    kind === k
                      ? "border-foreground/30 bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {k}
                </button>
              ))}
            </div>

            <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={excludeStarred}
                onChange={(e) => setExcludeStarred(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
              />
              <span>Skip starred</span>
            </label>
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
            <span className="font-mono text-[11px] text-muted-foreground">Sorted largest first</span>
          </div>

          {visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                <Inbox className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">
                No attachments match your filters
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Lower the size threshold or clear your search to inspect more messages.
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setThreshold("5M");
                    setKind("All");
                    setExcludeStarred(false);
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
            <ul className="divide-y divide-border" aria-label="Heavy attachment emails">
              {visibleItems.map((item) => {
                const isSelected = selectedIds.has(item.id) && !item.protectedKeep;
                const isFocused = activeFocused?.id === item.id;

                return (
                  <li
                    key={item.id}
                    onClick={() => setFocusedId(item.id)}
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
                        disabled={item.protectedKeep}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelection(item.id)}
                        aria-label={`Select ${item.attachmentName}`}
                        className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                      />

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {item.attachmentName}
                          </span>
                          <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                            {item.attachmentKind}
                          </Badge>
                          {item.starred && (
                            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                              <Star className="h-2.5 w-2.5" />
                              Starred
                            </Badge>
                          )}
                          {item.protectedKeep && (
                            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                              Kept
                            </Badge>
                          )}
                        </div>

                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {item.senderName} · {item.subject}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProtect(item.id);
                        }}
                        title={item.protectedKeep ? "Allow in Trash queue" : "Keep safe"}
                        aria-label={
                          item.protectedKeep
                            ? `Allow ${item.attachmentName} in Trash queue`
                            : `Keep ${item.attachmentName} safe`
                        }
                        className={cn(
                          "rounded-md p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          item.protectedKeep
                            ? "bg-[#0F766E]/10 text-[#0F766E]"
                            : "text-muted-foreground opacity-60 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                        )}
                      >
                        <Shield className="h-4 w-4" />
                      </button>

                      <div className="w-20 text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatSizeMb(item.sizeMb)}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {item.ageDays}d ago
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Right: Attachment Header Inspector */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          {activeFocused ? (
            <AttachmentInspector
              item={activeFocused}
              onToggleProtect={() => toggleProtect(activeFocused.id)}
              onTrashSingle={() => setConfirmTargetIds([activeFocused.id])}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-foreground">No attachment selected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick an email on the left to inspect its file metadata before moving it to Trash.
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
            Inspects attachment filenames and sizes from headers only (
            <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>). Files are
            never downloaded.
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">addLabelIds: [&quot;TRASH&quot;]</span>
      </div>

      {/* Floating Bottom Action Dock */}
      <AnimatePresence>
        {summary.selectedCount > 0 && (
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
                    {formatCount(summary.selectedCount)}
                  </span>{" "}
                  heavy email{summary.selectedCount === 1 ? "" : "s"} selected · frees{" "}
                  <span className="font-mono font-semibold tabular-nums text-[#5EEAD4]">
                    {formatSizeMb(summary.selectedSizeMb)}
                  </span>
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                  Moves to Gmail Trash (30-day recovery window)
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
                  onClick={() =>
                    setConfirmTargetIds(
                      items
                        .filter((i) => selectedIds.has(i.id) && !i.trashed && !i.protectedKeep)
                        .map((i) => i.id)
                    )
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Move to Trash
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Move to Trash Confirmation Dialog */}
      <Dialog
        open={confirmTargetIds !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTargetIds(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            Move {formatCount(confirmItems.length)} heavy email
            {confirmItems.length === 1 ? "" : "s"} to Trash?
          </DialogTitle>
          <DialogDescription>
            This applies the <code className="font-mono text-xs text-foreground">TRASH</code> label
            across{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {confirmPlan.totalBatches}
            </span>{" "}
            API call{confirmPlan.totalBatches === 1 ? "" : "s"} and frees{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatSizeMb(confirmSizeMb)}
            </span>{" "}
            once Trash is emptied. You can restore messages from Trash for 30 days.
          </DialogDescription>

          <ul className="mt-4 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-border bg-secondary/40 p-3 text-xs">
            {confirmItems.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">{item.attachmentName}</span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {formatSizeMb(item.sizeMb)}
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
              disabled={confirmItems.length === 0}
              onClick={() => confirmTargetIds && moveToTrash(confirmTargetIds)}
            >
              Move to Trash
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

function AttachmentInspector({
  item,
  onToggleProtect,
  onTrashSingle,
}: {
  item: HeavyAttachmentEmail;
  onToggleProtect: () => void;
  onTrashSingle: () => void;
}) {
  return (
    <div className="flex h-full flex-col justify-between space-y-5">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-foreground">
                {item.senderName}
              </h2>
              <Badge variant="neutral">{item.attachmentKind}</Badge>
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {item.senderEmail}
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            variant={item.protectedKeep ? "secondary" : "outline"}
            onClick={onToggleProtect}
          >
            <Shield className="h-3.5 w-3.5" />
            {item.protectedKeep ? "Kept safe" : "Keep safe"}
          </Button>
        </div>

        <div className="space-y-2 rounded-md border border-border bg-secondary/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>Email header</span>
            <span className="font-mono tabular-nums">{item.date}</span>
          </div>
          <p className="text-sm font-medium text-foreground">{item.subject}</p>
          <div className="flex items-center gap-2 rounded border border-border bg-card px-2.5 py-2 text-xs">
            <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
            <span className="truncate font-mono text-foreground">{item.attachmentName}</span>
            <span className="ml-auto shrink-0 font-mono font-semibold tabular-nums text-foreground">
              {formatSizeMb(item.sizeMb)}
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-card p-3 text-xs">
          <div>
            <dt className="text-muted-foreground">Message age</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
              {item.ageDays} days old
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Starred status</dt>
            <dd className="mt-0.5 font-mono font-semibold text-foreground">
              {item.starred ? "Starred" : "Not starred"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-border pt-4">
        <Button
          type="button"
          className="w-full"
          disabled={item.protectedKeep || item.trashed}
          onClick={onTrashSingle}
        >
          <Trash2 className="h-4 w-4" />
          {item.protectedKeep
            ? "Protected from Trash"
            : `Move to Trash (${formatSizeMb(item.sizeMb)})`}
        </Button>
      </div>
    </div>
  );
}

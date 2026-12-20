import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Inbox,
  MailCheck,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { TrashSpamPanel, AttachmentsPanel } from "@/components/PopupStoragePanels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SAMPLE_SENDERS } from "@/data/sampleSenders";
import { SAMPLE_ATTACHMENTS, SAMPLE_TRASH_SPAM } from "@/data/sampleStorage";
import {
  ATTACHMENT_ACTION_CONFIG,
  buildAttachmentQuery,
  buildGmailQuery,
  buildTrashSpamQuery,
  calculateBatchPlan,
  filterAttachmentItems,
  filterClusters,
  filterTrashSpamClusters,
  formatCount,
  formatSizeMb,
  MAX_BATCH_SIZE,
  UNREAD_LABEL,
  type AgeFilter,
  type AttachmentAction,
  type AttachmentItem,
  type AttachmentThreshold,
  type MailCategory,
  type PopupMode,
  type SenderCluster,
  type TrashSpamBucket,
  type TrashSpamCluster,
} from "@/lib/batchPlan";
import {
  isExtensionRuntime,
  runLiveBatchDelete,
  runLiveBatchModify,
  runLiveDryRun,
  runLiveMarkRead,
} from "@/lib/extensionBridge";
import type { DryRunEstimate } from "@/lib/gmailApi";
import { cn } from "@/lib/utils";

const MODE_TABS: Array<{ id: PopupMode; label: string }> = [
  { id: "unread", label: "Unread" },
  { id: "trash-spam", label: "Trash & Spam" },
  { id: "attachments", label: "Heavy Files" },
];

const CATEGORIES: MailCategory[] = ["All", "Promotions", "Updates", "Social"];
const AGE_OPTIONS: Array<{ value: AgeFilter; label: string }> = [
  { value: "all", label: "Any age" },
  { value: "30d", label: "> 30d" },
  { value: "90d", label: "> 90d" },
  { value: "365d", label: "> 1y" },
];

interface RunningBatchState {
  label: string;
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
}

interface ActionResultState {
  mode: PopupMode;
  message: string;
  elapsedSec: string;
  previousClusters?: SenderCluster[];
  previousAttachments?: AttachmentItem[];
}

function toggleSetMember(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function PopupApp() {
  const inExtension = useMemo(() => isExtensionRuntime(), []);
  const [liveMode, setLiveMode] = useState(false);
  const [mode, setMode] = useState<PopupMode>("unread");

  // Unread mode state
  const [clusters, setClusters] = useState<SenderCluster[]>(SAMPLE_SENDERS);
  const [category, setCategory] = useState<MailCategory>("All");
  const [age, setAge] = useState<AgeFilter>("all");
  const [protectStarred, setProtectStarred] = useState(true);
  const [selectedSenderIds, setSelectedSenderIds] = useState<Set<string>>(
    () => new Set(["github", "linkedin"])
  );

  // Trash & Spam mode state
  const [trashSpam, setTrashSpam] = useState<TrashSpamCluster[]>(SAMPLE_TRASH_SPAM);
  const [trashBucket, setTrashBucket] = useState<TrashSpamBucket>("all");
  const [selectedTrashIds, setSelectedTrashIds] = useState<Set<string>>(
    () => new Set(["trash-ci-bundles", "spam-ad-networks"])
  );
  const [ackPermanentDelete, setAckPermanentDelete] = useState(false);

  // Heavy Attachments mode state
  const [attachments, setAttachments] = useState<AttachmentItem[]>(SAMPLE_ATTACHMENTS);
  const [attThreshold, setAttThreshold] = useState<AttachmentThreshold>("5M");
  const [attProtectStarred, setAttProtectStarred] = useState(true);
  const [attAction, setAttAction] = useState<AttachmentAction>("TRASH");
  const [selectedAttIds, setSelectedAttIds] = useState<Set<string>>(
    () => new Set(["att-demo-video", "att-ci-bundle"])
  );

  // Shared execution / scan / feedback state
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<RunningBatchState | null>(null);
  const [resultBanner, setResultBanner] = useState<ActionResultState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [liveScan, setLiveScan] = useState<{ query: string; estimate: DryRunEstimate } | null>(
    null
  );

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Unread derived values
  const visibleClusters = useMemo(
    () => filterClusters(clusters, category, age),
    [clusters, category, age]
  );
  const selectableVisibleSenders = useMemo(
    () => visibleClusters.filter((c) => !c.protectedVip),
    [visibleClusters]
  );
  const selectedClusters = useMemo(
    () =>
      visibleClusters.filter(
        (c) => selectedSenderIds.has(c.id) && c.unreadCount > 0 && !c.protectedVip
      ),
    [visibleClusters, selectedSenderIds]
  );
  const selectedUnreadCount = useMemo(
    () => selectedClusters.reduce((sum, c) => sum + c.unreadCount, 0),
    [selectedClusters]
  );
  const selectedUnreadMb = useMemo(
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

  // Trash & Spam derived values
  const visibleTrashSpam = useMemo(
    () => filterTrashSpamClusters(trashSpam, trashBucket),
    [trashSpam, trashBucket]
  );
  const selectedTrashClusters = useMemo(
    () => visibleTrashSpam.filter((c) => selectedTrashIds.has(c.id) && c.messageCount > 0),
    [visibleTrashSpam, selectedTrashIds]
  );
  const selectedTrashCount = useMemo(
    () => selectedTrashClusters.reduce((sum, c) => sum + c.messageCount, 0),
    [selectedTrashClusters]
  );
  const selectedTrashMb = useMemo(
    () => selectedTrashClusters.reduce((sum, c) => sum + c.totalSizeMb, 0),
    [selectedTrashClusters]
  );

  // Heavy Attachments derived values
  const visibleAttachments = useMemo(
    () => filterAttachmentItems(attachments, attThreshold, attProtectStarred),
    [attachments, attThreshold, attProtectStarred]
  );
  const selectedAttachmentItems = useMemo(
    () =>
      visibleAttachments.filter((i) => selectedAttIds.has(i.id) && !i.protectedKeep),
    [visibleAttachments, selectedAttIds]
  );
  const selectedAttCount = selectedAttachmentItems.length;
  const selectedAttMb = useMemo(
    () => selectedAttachmentItems.reduce((sum, i) => sum + i.sizeMb, 0),
    [selectedAttachmentItems]
  );
  const keptAttachmentCount = useMemo(
    () => attachments.filter((i) => i.protectedKeep).length,
    [attachments]
  );

  const activeQuery = useMemo(() => {
    if (mode === "trash-spam") {
      return buildTrashSpamQuery(trashBucket);
    }
    if (mode === "attachments") {
      return buildAttachmentQuery({
        threshold: attThreshold,
        protectStarred: attProtectStarred,
      });
    }
    return buildGmailQuery({ category, age, protectStarred });
  }, [mode, trashBucket, attThreshold, attProtectStarred, category, age, protectStarred]);

  const activeLiveEstimate =
    liveMode && inExtension && liveScan?.query === activeQuery ? liveScan.estimate : null;

  const previewCount =
    mode === "unread"
      ? selectedUnreadCount
      : mode === "trash-spam"
        ? selectedTrashCount
        : selectedAttCount;

  const previewSizeMb =
    mode === "unread"
      ? selectedUnreadMb
      : mode === "trash-spam"
        ? selectedTrashMb
        : selectedAttMb;

  const effectiveCount = activeLiveEstimate ? activeLiveEstimate.matchedCount : previewCount;
  const effectiveSizeMb = activeLiveEstimate ? activeLiveEstimate.estimatedMb : previewSizeMb;
  const batchPlan = useMemo(() => calculateBatchPlan(effectiveCount), [effectiveCount]);

  const allVisibleSendersSelected =
    selectableVisibleSenders.length > 0 &&
    selectableVisibleSenders.every((c) => selectedSenderIds.has(c.id));

  function clearTransientPrompts() {
    setConfirming(false);
    setAckPermanentDelete(false);
    setErrorMessage(null);
  }

  function handleModeChange(nextMode: PopupMode) {
    if (running !== null) return;
    clearTransientPrompts();
    setMode(nextMode);
  }

  function cancelRunningPreview() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  async function handleLiveDryRunScan() {
    if (!inExtension || !liveMode || scanning || running !== null) return;
    clearTransientPrompts();
    setScanning(true);
    try {
      const estimate = await runLiveDryRun(activeQuery);
      setLiveScan({ query: activeQuery, estimate });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to scan Gmail.");
    } finally {
      setScanning(false);
    }
  }

  function runSimulatedBatch(
    label: string,
    total: number,
    onComplete: (elapsedSec: string) => void
  ) {
    const plan = calculateBatchPlan(total);
    const startedAt = performance.now();
    let batch = 1;
    let processed = 0;

    setRunning({
      label,
      totalMessages: total,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches: plan.totalBatches,
    });

    const step = () => {
      const chunk = Math.min(MAX_BATCH_SIZE, total - processed);
      processed += chunk;

      setRunning({
        label,
        totalMessages: total,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches: plan.totalBatches,
      });

      if (batch >= plan.totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setRunning(null);
        timerRef.current = null;
        onComplete(elapsedSec);
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(step, 120);
    };

    timerRef.current = window.setTimeout(step, 120);
  }

  async function handleConfirmExecute() {
    if (running !== null) return;
    if (mode === "trash-spam" && !ackPermanentDelete) return;
    if (!liveMode && previewCount === 0) return;

    setConfirming(false);
    setAckPermanentDelete(false);
    setErrorMessage(null);
    setResultBanner(null);

    if (liveMode && inExtension) {
      const estimatedTotal = activeLiveEstimate?.matchedCount ?? 1;
      const estimatedBatches = Math.max(1, calculateBatchPlan(estimatedTotal).totalBatches);
      setRunning({
        label:
          mode === "trash-spam"
            ? "Deleting Trash & Spam"
            : mode === "attachments"
              ? ATTACHMENT_ACTION_CONFIG[attAction].label
              : `Removing ${UNREAD_LABEL}`,
        totalMessages: estimatedTotal,
        processedMessages: 0,
        currentBatch: 1,
        totalBatches: estimatedBatches,
      });

      try {
        const result =
          mode === "trash-spam"
            ? await runLiveBatchDelete(activeQuery)
            : mode === "attachments"
              ? await runLiveBatchModify(
                  activeQuery,
                  ATTACHMENT_ACTION_CONFIG[attAction].addLabelIds,
                  ATTACHMENT_ACTION_CONFIG[attAction].removeLabelIds
                )
              : await runLiveMarkRead(activeQuery);

        setRunning(null);
        setLiveScan(null);
        const verb =
          mode === "trash-spam"
            ? "Deleted"
            : mode === "attachments"
              ? attAction === "TRASH"
                ? "Moved to Trash:"
                : "Archived"
              : "Marked read:";
        setResultBanner({
          mode,
          message: `${verb} ${formatCount(result.processedCount)}`,
          elapsedSec: (result.elapsedMs / 1000).toFixed(1),
        });
      } catch (err: unknown) {
        setRunning(null);
        setErrorMessage(err instanceof Error ? err.message : "Gmail API request failed.");
      }
      return;
    }

    // Preview mode simulation
    if (mode === "unread") {
      const snapshot = clusters.map((c) => ({ ...c }));
      const targetIds = new Set(selectedClusters.map((c) => c.id));
      const total = selectedUnreadCount;
      runSimulatedBatch(`Removing ${UNREAD_LABEL}`, total, (elapsedSec) => {
        setClusters((prev) =>
          prev.map((c) => (targetIds.has(c.id) ? { ...c, unreadCount: 0 } : c))
        );
        setSelectedSenderIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setResultBanner({
          mode: "unread",
          message: `Marked ${formatCount(total)} read`,
          elapsedSec,
          previousClusters: snapshot,
        });
      });
      return;
    }

    if (mode === "trash-spam") {
      const targetIds = new Set(selectedTrashClusters.map((c) => c.id));
      const total = selectedTrashCount;
      const freedMb = selectedTrashMb;
      runSimulatedBatch("Deleting Trash & Spam", total, (elapsedSec) => {
        setTrashSpam((prev) =>
          prev.map((c) =>
            targetIds.has(c.id) ? { ...c, messageCount: 0, totalSizeMb: 0 } : c
          )
        );
        setSelectedTrashIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });
        setResultBanner({
          mode: "trash-spam",
          message: `Purged ${formatCount(total)} (${formatSizeMb(freedMb)})`,
          elapsedSec,
        });
      });
      return;
    }

    const snapshot = attachments.map((a) => ({ ...a }));
    const targetIds = new Set(selectedAttachmentItems.map((a) => a.id));
    const total = selectedAttCount;
    const freedMb = selectedAttMb;
    const actionCfg = ATTACHMENT_ACTION_CONFIG[attAction];
    runSimulatedBatch(actionCfg.label, total, (elapsedSec) => {
      setAttachments((prev) => prev.filter((a) => !targetIds.has(a.id)));
      setSelectedAttIds((prev) => {
        const next = new Set(prev);
        targetIds.forEach((id) => next.delete(id));
        return next;
      });
      setResultBanner({
        mode: "attachments",
        message: `${actionCfg.label}: ${formatCount(total)} (${formatSizeMb(freedMb)})`,
        elapsedSec,
        previousAttachments: snapshot,
      });
    });
  }

  function handleUndo() {
    if (!resultBanner) return;
    if (resultBanner.previousClusters) {
      setClusters(resultBanner.previousClusters);
    }
    if (resultBanner.previousAttachments) {
      setAttachments(resultBanner.previousAttachments);
    }
    setResultBanner(null);
  }

  function handleResetSample() {
    cancelRunningPreview();
    clearTransientPrompts();
    setResultBanner(null);
    setLiveScan(null);
    if (mode === "unread") {
      setClusters(SAMPLE_SENDERS);
      setCategory("All");
      setAge("all");
      setProtectStarred(true);
      setSelectedSenderIds(new Set(["github", "linkedin"]));
    } else if (mode === "trash-spam") {
      setTrashSpam(SAMPLE_TRASH_SPAM);
      setTrashBucket("all");
      setSelectedTrashIds(new Set(["trash-ci-bundles", "spam-ad-networks"]));
    } else {
      setAttachments(SAMPLE_ATTACHMENTS);
      setAttThreshold("5M");
      setAttProtectStarred(true);
      setAttAction("TRASH");
      setSelectedAttIds(new Set(["att-demo-video", "att-ci-bundle"]));
    }
  }

  const canStartAction =
    !scanning && running === null && (liveMode && inExtension ? true : previewCount > 0);

  const kpiSubline = useMemo(() => {
    if (activeLiveEstimate) {
      const prefix = activeLiveEstimate.extrapolated ? "~" : "";
      return `${prefix}${formatSizeMb(effectiveSizeMb)} matched in Gmail`;
    }
    if (mode === "unread") {
      return `${selectedClusters.length} ${selectedClusters.length === 1 ? "sender" : "senders"} · ${formatSizeMb(selectedUnreadMb)}`;
    }
    if (mode === "trash-spam") {
      return `${selectedTrashClusters.length} ${selectedTrashClusters.length === 1 ? "folder" : "folders"} · ${formatSizeMb(selectedTrashMb)}`;
    }
    return `${selectedAttCount} ${selectedAttCount === 1 ? "file" : "files"} · ${formatSizeMb(selectedAttMb)}`;
  }, [
    activeLiveEstimate,
    effectiveSizeMb,
    mode,
    selectedClusters.length,
    selectedUnreadMb,
    selectedTrashClusters.length,
    selectedTrashMb,
    selectedAttCount,
    selectedAttMb,
  ]);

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
                <p className="text-[11px] text-muted-foreground">Header-only Gmail cleanup</p>
              </div>
            </div>

            {inExtension ? (
              <button
                type="button"
                onClick={() => {
                  clearTransientPrompts();
                  setLiveScan(null);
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

          {/* 3-Mode Segmented Navigation */}
          <nav
            aria-label="Cleanup modes"
            className="grid grid-cols-3 gap-1 border-b border-border bg-secondary/30 px-4 py-2"
          >
            {MODE_TABS.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={running !== null}
                  onClick={() => handleModeChange(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-center text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    active
                      ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Dry-Run KPI Strip */}
          <section className="space-y-2.5 border-b border-border bg-secondary/40 px-4 py-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-border bg-card px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {activeLiveEstimate
                    ? "Live Gmail match"
                    : mode === "unread"
                      ? "Queued to mark read"
                      : mode === "trash-spam"
                        ? "Queued to purge"
                        : "Heavy files selected"}
                </p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                  {liveMode && inExtension && !activeLiveEstimate
                    ? "—"
                    : formatCount(effectiveCount)}
                </p>
                <p className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                  {liveMode && inExtension && !activeLiveEstimate
                    ? "Click Scan to count"
                    : kpiSubline}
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
                  {liveMode && inExtension && !activeLiveEstimate
                    ? "—"
                    : formatCount(batchPlan.totalBatches)}
                </p>
                <p className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                  {liveMode && inExtension && !activeLiveEstimate
                    ? "1,000 IDs per call"
                    : batchPlan.totalBatches > 0
                      ? `~${batchPlan.estimatedSeconds.toFixed(1)}s · 1,000/call`
                      : "Select items below"}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
              <code className="truncate font-mono text-[11px] text-foreground" title={activeQuery}>
                {activeQuery}
              </code>
              {liveMode && inExtension ? (
                <button
                  type="button"
                  onClick={handleLiveDryRunScan}
                  disabled={scanning || running !== null}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium text-foreground hover:bg-secondary/80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw className={cn("h-3 w-3", scanning && "animate-spin")} />
                  {scanning ? "Scanning" : "Scan"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleResetSample}
                  title="Reset preview data"
                  aria-label="Reset preview data"
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </section>

          {/* Active Mode Content */}
          {mode === "unread" ? (
            <>
              <section className="space-y-2 border-b border-border px-4 py-2.5">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Category filter">
                  {CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        disabled={running !== null}
                        onClick={() => {
                          clearTransientPrompts();
                          setCategory(cat);
                        }}
                        className={cn(
                          "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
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
                        disabled={running !== null}
                        onClick={() => {
                          clearTransientPrompts();
                          setAge(opt.value);
                        }}
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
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
                      disabled={running !== null}
                      onChange={(e) => setProtectStarred(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
                    />
                    <span>Skip starred</span>
                  </label>
                </div>
              </section>

              <section className="flex flex-col">
                <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => {
                      clearTransientPrompts();
                      setSelectedSenderIds((prev) => {
                        const next = new Set(prev);
                        if (allVisibleSendersSelected) {
                          selectableVisibleSenders.forEach((c) => next.delete(c.id));
                        } else {
                          selectableVisibleSenders.forEach((c) => next.add(c.id));
                        }
                        return next;
                      });
                    }}
                    disabled={selectableVisibleSenders.length === 0 || running !== null}
                    className="rounded font-medium text-foreground hover:underline disabled:no-underline disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {allVisibleSendersSelected
                      ? "Clear visible"
                      : `Select visible (${selectableVisibleSenders.length})`}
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
                      {clusters.reduce((s, c) => s + c.unreadCount, 0) === 0
                        ? "Inbox Zero reached"
                        : "No senders match filters"}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {clusters.reduce((s, c) => s + c.unreadCount, 0) === 0
                        ? "All unread sample messages are now marked read."
                        : "Switch back to All categories or Any age."}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-3"
                      onClick={
                        clusters.reduce((s, c) => s + c.unreadCount, 0) === 0
                          ? handleResetSample
                          : () => {
                              setCategory("All");
                              setAge("all");
                            }
                      }
                    >
                      {clusters.reduce((s, c) => s + c.unreadCount, 0) === 0
                        ? "Restore sample"
                        : "Clear filters"}
                    </Button>
                  </div>
                ) : (
                  <ul
                    className="max-h-[244px] divide-y divide-border overflow-y-auto"
                    aria-label="Unread sender clusters"
                  >
                    {visibleClusters.map((cluster) => {
                      const isSelected =
                        selectedSenderIds.has(cluster.id) && !cluster.protectedVip;
                      return (
                        <li
                          key={cluster.id}
                          onClick={() => {
                            if (!cluster.protectedVip && running === null) {
                              clearTransientPrompts();
                              setSelectedSenderIds((prev) => toggleSetMember(prev, cluster.id));
                            }
                          }}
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
                              onChange={() => {
                                clearTransientPrompts();
                                setSelectedSenderIds((prev) => toggleSetMember(prev, cluster.id));
                              }}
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
                                clearTransientPrompts();
                                setClusters((prev) =>
                                  prev.map((c) =>
                                    c.id === cluster.id
                                      ? { ...c, protectedVip: !c.protectedVip }
                                      : c
                                  )
                                );
                                setSelectedSenderIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(cluster.id);
                                  return next;
                                });
                              }}
                              disabled={running !== null}
                              title={
                                cluster.protectedVip ? "Remove VIP shield" : "Protect as VIP"
                              }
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
            </>
          ) : mode === "trash-spam" ? (
            <TrashSpamPanel
              bucket={trashBucket}
              onBucketChange={(next) => {
                clearTransientPrompts();
                setTrashBucket(next);
              }}
              visibleClusters={visibleTrashSpam}
              totalRemainingCount={trashSpam.reduce((s, c) => s + c.messageCount, 0)}
              selectedIds={selectedTrashIds}
              disabled={running !== null}
              onToggleId={(id) => {
                clearTransientPrompts();
                setSelectedTrashIds((prev) => toggleSetMember(prev, id));
              }}
              onToggleSelectAll={() => {
                clearTransientPrompts();
                const allSelected =
                  visibleTrashSpam.length > 0 &&
                  visibleTrashSpam.every((c) => selectedTrashIds.has(c.id));
                setSelectedTrashIds((prev) => {
                  const next = new Set(prev);
                  if (allSelected) {
                    visibleTrashSpam.forEach((c) => next.delete(c.id));
                  } else {
                    visibleTrashSpam.forEach((c) => next.add(c.id));
                  }
                  return next;
                });
              }}
              onResetSample={handleResetSample}
            />
          ) : (
            <AttachmentsPanel
              threshold={attThreshold}
              onThresholdChange={(next) => {
                clearTransientPrompts();
                setAttThreshold(next);
              }}
              protectStarred={attProtectStarred}
              onProtectStarredChange={(val) => {
                clearTransientPrompts();
                setAttProtectStarred(val);
              }}
              action={attAction}
              onActionChange={(next) => {
                clearTransientPrompts();
                setAttAction(next);
              }}
              visibleItems={visibleAttachments}
              totalRemainingCount={attachments.length}
              selectedIds={selectedAttIds}
              keptCount={keptAttachmentCount}
              disabled={running !== null}
              onToggleId={(id) => {
                clearTransientPrompts();
                setSelectedAttIds((prev) => toggleSetMember(prev, id));
              }}
              onToggleKeep={(id) => {
                clearTransientPrompts();
                setAttachments((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, protectedKeep: !item.protectedKeep } : item
                  )
                );
                setSelectedAttIds((prev) => {
                  const next = new Set(prev);
                  next.delete(id);
                  return next;
                });
              }}
              onToggleSelectAll={() => {
                clearTransientPrompts();
                const selectable = visibleAttachments.filter((i) => !i.protectedKeep);
                const allSelected =
                  selectable.length > 0 && selectable.every((i) => selectedAttIds.has(i.id));
                setSelectedAttIds((prev) => {
                  const next = new Set(prev);
                  if (allSelected) {
                    selectable.forEach((i) => next.delete(i.id));
                  } else {
                    selectable.forEach((i) => next.add(i.id));
                  }
                  return next;
                });
              }}
              onResetSample={handleResetSample}
            />
          )}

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
                    {running.label} · Batch{" "}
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
                    className={cn("h-full", mode === "trash-spam" ? "bg-[#B91C1C]" : "bg-primary")}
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
                {!(liveMode && inExtension) && (
                  <div className="flex justify-end">
                    <Button type="button" size="sm" variant="ghost" onClick={cancelRunningPreview}>
                      Stop
                    </Button>
                  </div>
                )}
              </div>
            ) : confirming ? (
              <div
                className={cn(
                  "space-y-2.5 rounded-md border p-2.5",
                  mode === "trash-spam"
                    ? "border-[#B91C1C]/30 bg-[#B91C1C]/[0.05]"
                    : "border-border bg-secondary/50"
                )}
              >
                {liveMode && inExtension ? (
                  <p className="text-xs leading-relaxed text-foreground">
                    Run <code className="font-mono">{activeQuery}</code>
                    {activeLiveEstimate
                      ? ` (${formatCount(activeLiveEstimate.matchedCount)} messages)`
                      : ""}
                    ?{" "}
                    {mode === "trash-spam"
                      ? "Matching messages will be permanently deleted."
                      : mode === "attachments"
                        ? attAction === "TRASH"
                          ? "Matching emails will move to Trash (recoverable for 30 days)."
                          : "Matching emails will be archived (removed from Inbox)."
                        : `Removes ${UNREAD_LABEL} only. Nothing is deleted.`}
                  </p>
                ) : (
                  <p className="text-xs leading-relaxed text-foreground">
                    {mode === "trash-spam" ? (
                      <>
                        Permanently delete{" "}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCount(selectedTrashCount)}
                        </span>{" "}
                        messages ({formatSizeMb(selectedTrashMb)})? This cannot be undone.
                      </>
                    ) : mode === "attachments" ? (
                      <>
                        {ATTACHMENT_ACTION_CONFIG[attAction].label}{" "}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCount(selectedAttCount)}
                        </span>{" "}
                        emails ({formatSizeMb(selectedAttMb)})?{" "}
                        {attAction === "TRASH"
                          ? "Recoverable from Trash for 30 days."
                          : "Emails remain searchable in All Mail."}
                      </>
                    ) : (
                      <>
                        Remove <code className="font-mono">{UNREAD_LABEL}</code> from{" "}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCount(selectedUnreadCount)}
                        </span>{" "}
                        emails across{" "}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCount(batchPlan.totalBatches)}
                        </span>{" "}
                        API calls? Nothing is deleted.
                      </>
                    )}
                  </p>
                )}

                {mode === "trash-spam" && (
                  <label className="flex cursor-pointer items-start gap-2 rounded border border-[#B91C1C]/20 bg-card px-2 py-1.5 text-[11px] text-foreground">
                    <input
                      type="checkbox"
                      checked={ackPermanentDelete}
                      onChange={(e) => setAckPermanentDelete(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-border accent-[#B91C1C]"
                    />
                    <span>I understand this permanently deletes these messages.</span>
                  </label>
                )}

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setConfirming(false);
                      setAckPermanentDelete(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === "trash-spam" ? "destructive" : "default"}
                    disabled={mode === "trash-spam" && !ackPermanentDelete}
                    onClick={handleConfirmExecute}
                  >
                    {mode === "trash-spam"
                      ? "Delete Permanently"
                      : mode === "attachments"
                        ? `Confirm ${ATTACHMENT_ACTION_CONFIG[attAction].label}`
                        : "Confirm Mark Read"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {resultBanner && resultBanner.mode === mode && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-[#15803D]/30 bg-[#15803D]/10 px-2.5 py-1.5 text-xs text-[#166534]">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="font-mono tabular-nums">
                        {resultBanner.message} in {resultBanner.elapsedSec}s
                      </span>
                    </div>
                    {(resultBanner.previousClusters || resultBanner.previousAttachments) && (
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

                {mode === "trash-spam" ? (
                  <Button
                    type="button"
                    variant="destructive"
                    className="w-full"
                    disabled={!canStartAction}
                    onClick={() => {
                      setAckPermanentDelete(false);
                      setConfirming(true);
                    }}
                  >
                    <AlertTriangle className="h-4 w-4" />
                    {liveMode && inExtension
                      ? activeLiveEstimate
                        ? `Empty ${formatCount(activeLiveEstimate.matchedCount)} Matched`
                        : "Empty Trash & Spam"
                      : selectedTrashCount > 0
                        ? `Empty ${formatCount(selectedTrashCount)} (${formatSizeMb(selectedTrashMb)})`
                        : "Select folders to purge"}
                  </Button>
                ) : mode === "attachments" ? (
                  <Button
                    type="button"
                    className="w-full"
                    disabled={!canStartAction}
                    onClick={() => setConfirming(true)}
                  >
                    {attAction === "TRASH" ? (
                      <Trash2 className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                    {liveMode && inExtension
                      ? activeLiveEstimate
                        ? `${ATTACHMENT_ACTION_CONFIG[attAction].label} ${formatCount(activeLiveEstimate.matchedCount)}`
                        : `${ATTACHMENT_ACTION_CONFIG[attAction].label} > ${attThreshold}`
                      : selectedAttCount > 0
                        ? `${ATTACHMENT_ACTION_CONFIG[attAction].label} ${formatCount(selectedAttCount)} (${formatSizeMb(selectedAttMb)})`
                        : "Select files to clean"}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    className="w-full"
                    disabled={!canStartAction}
                    onClick={() => setConfirming(true)}
                  >
                    <MailCheck className="h-4 w-4" />
                    {liveMode && inExtension
                      ? activeLiveEstimate
                        ? `Mark ${formatCount(activeLiveEstimate.matchedCount)} Read`
                        : "Mark Matching Read"
                      : selectedUnreadCount > 0
                        ? `Mark ${formatCount(selectedUnreadCount)} Read`
                        : "Select senders to clean"}
                  </Button>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
              <span>Reads headers and sizes only. Email bodies stay in Gmail.</span>
            </div>
          </footer>
        </div>
      </div>
    </MotionConfig>
  );
}

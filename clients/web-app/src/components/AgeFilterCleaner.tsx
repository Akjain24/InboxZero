import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Inbox,
  MailCheck,
  RotateCcw,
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
import {
  INITIAL_AGE_SAMPLE_EMAILS,
  type AgeSampleEmail,
} from "@/data/sampleAgeEmails";
import {
  AGE_ACTIONS,
  applyAgeActionToSample,
  buildAgeFilterQuery,
  calculateBatchPlan,
  formatCount,
  formatSizeMb,
  getActionMeta,
  GMAIL_MODIFY_SCOPE,
  matchesAgeFilterAction,
  MAX_BATCH_SIZE,
  parseOlderThanDays,
  summarizeAgeBuckets,
  type AgeCleanActionId,
} from "@/lib/ageFilterPlan";
import { cn } from "@/lib/utils";

interface UndoSnapshot {
  emails: AgeSampleEmail[];
  olderThanDays: number;
  actionLabel: string;
  affectedCount: number;
  elapsedSec: string;
}

interface RunningBatch {
  olderThanDays: number;
  actionLabel: string;
  totalMessages: number;
  processedMessages: number;
  currentBatch: number;
  totalBatches: number;
}

export function AgeFilterCleaner() {
  const [emails, setEmails] = useState<AgeSampleEmail[]>(INITIAL_AGE_SAMPLE_EMAILS);
  const [olderThanDays, setOlderThanDays] = useState<number>(90);
  const [customDaysInput, setCustomDaysInput] = useState<string>("90");
  const [daysError, setDaysError] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<AgeCleanActionId>("MARK_READ");
  const [excludeStarred, setExcludeStarred] = useState<boolean>(true);

  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [running, setRunning] = useState<RunningBatch | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const actionMeta = useMemo(() => getActionMeta(selectedAction), [selectedAction]);

  const presetSummaries = useMemo(
    () => summarizeAgeBuckets(emails, selectedAction, excludeStarred),
    [emails, selectedAction, excludeStarred]
  );

  const previewSamples = useMemo(
    () =>
      emails.filter((email) =>
        matchesAgeFilterAction(email, olderThanDays, selectedAction, excludeStarred)
      ),
    [emails, olderThanDays, selectedAction, excludeStarred]
  );

  const matchedMailboxCount = useMemo(
    () => previewSamples.reduce((sum, e) => sum + e.mailboxCount, 0),
    [previewSamples]
  );

  const matchedSizeMb = useMemo(
    () =>
      Number(
        previewSamples
          .reduce((sum, e) => sum + (e.sizeKb * e.mailboxCount) / 1024, 0)
          .toFixed(1)
      ),
    [previewSamples]
  );

  const protectedStarredCount = useMemo(
    () =>
      emails.filter(
        (email) =>
          !email.trashed &&
          email.ageDays > olderThanDays &&
          email.starred &&
          excludeStarred &&
          matchesAgeFilterAction(email, olderThanDays, selectedAction, false)
      ).length,
    [emails, olderThanDays, selectedAction, excludeStarred]
  );

  const liveQuery = useMemo(
    () =>
      buildAgeFilterQuery({
        olderThanDays,
        action: selectedAction,
        excludeStarred,
      }),
    [olderThanDays, selectedAction, excludeStarred]
  );

  const batchPlan = useMemo(
    () => calculateBatchPlan(matchedMailboxCount),
    [matchedMailboxCount]
  );

  const labelSummary = useMemo(() => {
    const add = actionMeta.addLabelIds.length > 0 ? `+${actionMeta.addLabelIds.join(",")}` : null;
    const remove =
      actionMeta.removeLabelIds.length > 0 ? `-${actionMeta.removeLabelIds.join(",")}` : null;
    return [add, remove].filter(Boolean).join(" ") || "No label changes";
  }, [actionMeta]);

  function selectPresetDays(days: number) {
    setOlderThanDays(days);
    setCustomDaysInput(String(days));
    setDaysError(null);
  }

  function handleCustomDaysSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseOlderThanDays(customDaysInput);
    if (!parsed.ok) {
      setDaysError(parsed.error);
      return;
    }
    setOlderThanDays(parsed.days);
    setCustomDaysInput(String(parsed.days));
    setDaysError(null);
  }

  function cancelRun() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(null);
  }

  function handleExecuteConfirmed() {
    if (matchedMailboxCount === 0 || running !== null) return;
    setConfirmOpen(false);
    setUndoSnapshot(null);

    const snapshot = emails.map((e) => ({ ...e }));
    const targetDays = olderThanDays;
    const targetAction = selectedAction;
    const targetExcludeStarred = excludeStarred;
    const targetActionLabel = actionMeta.shortLabel;
    const total = matchedMailboxCount;
    const totalBatches = batchPlan.totalBatches;
    const startedAt = performance.now();

    let batch = 1;
    let processed = 0;

    setRunning({
      olderThanDays: targetDays,
      actionLabel: targetActionLabel,
      totalMessages: total,
      processedMessages: 0,
      currentBatch: 0,
      totalBatches,
    });

    const step = () => {
      const chunk = Math.min(MAX_BATCH_SIZE, total - processed);
      processed += chunk;

      setRunning({
        olderThanDays: targetDays,
        actionLabel: targetActionLabel,
        totalMessages: total,
        processedMessages: processed,
        currentBatch: batch,
        totalBatches,
      });

      if (batch >= totalBatches) {
        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        const { updated } = applyAgeActionToSample(
          snapshot,
          targetDays,
          targetAction,
          targetExcludeStarred
        );
        setEmails(updated);
        setRunning(null);
        setUndoSnapshot({
          emails: snapshot,
          olderThanDays: targetDays,
          actionLabel: targetActionLabel,
          affectedCount: total,
          elapsedSec,
        });
        timerRef.current = null;
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(step, 110);
    };

    timerRef.current = window.setTimeout(step, 110);
  }

  function handleUndo() {
    if (!undoSnapshot) return;
    setEmails(undoSnapshot.emails);
    setUndoSnapshot(null);
  }

  function handleResetSample() {
    cancelRun();
    setConfirmOpen(false);
    setUndoSnapshot(null);
    setEmails(INITIAL_AGE_SAMPLE_EMAILS);
    setOlderThanDays(90);
    setCustomDaysInput("90");
    setDaysError(null);
    setSelectedAction("MARK_READ");
    setExcludeStarred(true);
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Age cutoff"
          value={`> ${formatCount(olderThanDays)}d`}
          subtext={`older_than:${olderThanDays}d`}
        />
        <KpiCard
          label="Dry-run matches"
          value={formatCount(matchedMailboxCount)}
          subtext={`${previewSamples.length} sample slices · ${formatSizeMb(matchedSizeMb)}`}
          accent={matchedMailboxCount > 0}
        />
        <KpiCard
          label="Gmail API batches"
          value={formatCount(batchPlan.totalBatches)}
          subtext={
            batchPlan.totalBatches > 0
              ? `~${batchPlan.estimatedSeconds.toFixed(1)}s · 1,000 IDs/call`
              : "No pending calls"
          }
        />
        <KpiCard
          label="Label mutation"
          value={labelSummary}
          subtext={`batchModify · ${batchPlan.listPages} list pages`}
        />
      </div>

      {/* Running Progress or Undo Banner */}
      <AnimatePresence>
        {running && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14 }}
            role="status"
            aria-live="polite"
            className="rounded-lg border border-border bg-card p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                Applying <span className="font-semibold">{running.actionLabel}</span> to emails
                older than{" "}
                <span className="font-mono tabular-nums">{running.olderThanDays}d</span> · Batch{" "}
                <span className="font-mono tabular-nums">
                  {running.currentBatch}/{running.totalBatches}
                </span>
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {formatCount(running.processedMessages)} / {formatCount(running.totalMessages)}
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-secondary">
              <motion.div
                className="h-full bg-primary"
                initial={{ width: 0 }}
                animate={{
                  width: `${Math.min(
                    100,
                    Math.round((running.processedMessages / running.totalMessages) * 100)
                  )}%`,
                }}
                transition={{ duration: 0.1, ease: "easeOut" }}
              />
            </div>
            <div className="mt-2.5 flex justify-end">
              <Button type="button" size="sm" variant="outline" onClick={cancelRun}>
                Stop
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {undoSnapshot && !running && (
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
                {undoSnapshot.actionLabel} applied to{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatCount(undoSnapshot.affectedCount)}
                </span>{" "}
                emails older than{" "}
                <span className="font-mono tabular-nums">{undoSnapshot.olderThanDays}d</span> in{" "}
                <span className="font-mono tabular-nums">{undoSnapshot.elapsedSec}s</span>.
              </span>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleUndo}>
              Undo
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Threshold & Action Controls */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="p-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">1. Set age threshold</h2>
                <p className="text-xs text-muted-foreground">
                  Clean messages strictly older than a fixed day cutoff.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetSample}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Age presets">
              {presetSummaries.map((preset) => {
                const active = olderThanDays === preset.days;
                return (
                  <button
                    key={preset.days}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={running !== null}
                    onClick={() => selectPresetDays(preset.days)}
                    className={cn(
                      "rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      active
                        ? "border-[#0F766E]/50 bg-[#0F766E]/[0.06]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        <CalendarClock
                          className={cn(
                            "h-3.5 w-3.5 shrink-0",
                            active ? "text-[#0F766E]" : "text-muted-foreground"
                          )}
                        />
                        &gt; {preset.days}d
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {formatCount(preset.matchingCount)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatSizeMb(preset.sizeMb)}
                    </p>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleCustomDaysSubmit} className="mt-3.5 border-t border-border pt-3">
              <label
                htmlFor="custom-age-days"
                className="block text-xs font-medium text-foreground"
              >
                Custom threshold (days)
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="custom-age-days"
                  type="text"
                  inputMode="numeric"
                  value={customDaysInput}
                  disabled={running !== null}
                  aria-invalid={daysError !== null}
                  aria-describedby={daysError ? "custom-age-days-error" : undefined}
                  onChange={(e) => {
                    setCustomDaysInput(e.target.value);
                    if (daysError) setDaysError(null);
                  }}
                  placeholder="e.g. 45"
                  className={cn(
                    "h-9 w-full rounded-md border bg-card px-3 font-mono text-sm tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    daysError ? "border-[#B91C1C]" : "border-border"
                  )}
                />
                <Button type="submit" size="sm" variant="outline" disabled={running !== null}>
                  Apply
                </Button>
              </div>
              {daysError && (
                <p
                  id="custom-age-days-error"
                  role="alert"
                  className="mt-1.5 text-xs text-[#991B1B]"
                >
                  {daysError}
                </p>
              )}
            </form>
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold text-foreground">2. Choose bulk action</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Matches Day 4 <code className="font-mono">AgeFilterService</code> label rules.
            </p>

            <div className="mt-3 space-y-2" role="radiogroup" aria-label="Age bulk action">
              {AGE_ACTIONS.map((action) => {
                const active = action.id === selectedAction;
                return (
                  <button
                    key={action.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={running !== null}
                    onClick={() => setSelectedAction(action.id)}
                    className={cn(
                      "w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      active
                        ? action.destructive
                          ? "border-[#B91C1C]/50 bg-[#B91C1C]/[0.05]"
                          : "border-[#0F766E]/50 bg-[#0F766E]/[0.06]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ActionIcon action={action.id} active={active} />
                        <span className="text-sm font-medium text-foreground">{action.label}</span>
                      </div>
                      {action.destructive && (
                        <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                          Moves to Trash
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{action.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 flex items-center justify-between border-t border-border pt-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={excludeStarred}
                  disabled={running !== null}
                  onChange={(e) => setExcludeStarred(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-[#0F766E]"
                />
                <span>Skip starred messages (-is:starred)</span>
              </label>

              {protectedStarredCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#0F766E]">
                  {protectedStarredCount} starred kept safe
                </span>
              )}
            </div>
          </Card>
        </div>

        {/* Right: Dry-Run Preview & Matching Headers */}
        <Card className="flex flex-col justify-between overflow-hidden lg:col-span-7">
          <div>
            <div className="border-b border-border bg-secondary/40 px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Dry-run preview: older than{" "}
                    <span className="font-mono tabular-nums">{olderThanDays}</span> days
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Sample headers returned before any labels are modified.
                  </p>
                </div>
                <Badge variant={matchedMailboxCount > 0 ? "accent" : "neutral"}>
                  <span className="font-mono tabular-nums">
                    {formatCount(matchedMailboxCount)}
                  </span>{" "}
                  matching
                </Badge>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs">
                <span className="font-medium text-muted-foreground">Query:</span>
                <code className="font-mono text-foreground">{liveQuery}</code>
              </div>

              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-md border border-border bg-card px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                  addLabelIds:{" "}
                  <span className="text-foreground">
                    {JSON.stringify(actionMeta.addLabelIds)}
                  </span>
                </div>
                <div className="rounded-md border border-border bg-card px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                  removeLabelIds:{" "}
                  <span className="text-foreground">
                    {JSON.stringify(actionMeta.removeLabelIds)}
                  </span>
                </div>
              </div>
            </div>

            {previewSamples.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
                  <Inbox className="h-5 w-5 text-muted-foreground" />
                </div>
                <p className="mt-3 text-sm font-semibold text-foreground">
                  No emails older than {formatCount(olderThanDays)} days match &ldquo;
                  {actionMeta.shortLabel}&rdquo;
                </p>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                  Lower the day threshold, switch bulk action, or restore the sample headers.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  {olderThanDays > 30 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => selectPresetDays(30)}
                    >
                      Try &gt; 30d
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={handleResetSample}>
                    Restore sample
                  </Button>
                </div>
              </div>
            ) : (
              <ul
                className="divide-y divide-border"
                aria-label={`Emails older than ${olderThanDays} days preview headers`}
              >
                {previewSamples.map((email) => (
                  <li key={email.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {email.senderName}
                        </span>
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {email.senderEmail}
                        </span>
                        {email.unread && (
                          <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                            Unread
                          </Badge>
                        )}
                        {email.inInbox && (
                          <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                            Inbox
                          </Badge>
                        )}
                        {email.starred && (
                          <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                            <Star className="h-2.5 w-2.5" />
                            Starred
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{email.subject}</p>
                    </div>

                    <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                      <p className="text-foreground">{email.date}</p>
                      <p>
                        {formatCount(email.mailboxCount)} msgs ·{" "}
                        {formatSizeMb((email.sizeKb * email.mailboxCount) / 1024)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-border bg-card px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-muted-foreground">
                {matchedMailboxCount > 0 ? (
                  <span>
                    Ready to process{" "}
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {formatCount(matchedMailboxCount)}
                    </span>{" "}
                    emails in{" "}
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {formatCount(batchPlan.totalBatches)}
                    </span>{" "}
                    API calls.
                  </span>
                ) : (
                  <span>Nothing queued older than {formatCount(olderThanDays)} days.</span>
                )}
              </div>

              <Button
                type="button"
                variant={actionMeta.destructive ? "destructive" : "default"}
                disabled={matchedMailboxCount === 0 || running !== null}
                onClick={() => setConfirmOpen(true)}
              >
                <ActionIcon action={selectedAction} active={false} onButton />
                {matchedMailboxCount > 0
                  ? `${actionMeta.shortLabel} (${formatCount(matchedMailboxCount)})`
                  : "Nothing to clean"}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Scope Transparency Footer */}
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
          <span>
            Reads message IDs and headers only (
            <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>). Email bodies
            are never fetched.
          </span>
        </div>
        <span className="font-mono text-[11px] text-foreground">{liveQuery}</span>
      </div>

      {/* Confirmation Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogTitle>
            {actionMeta.shortLabel} {formatCount(matchedMailboxCount)} emails older than{" "}
            {formatCount(olderThanDays)} days?
          </DialogTitle>
          <DialogDescription>
            InboxZero will query{" "}
            <code className="font-mono text-xs text-foreground">{liveQuery}</code> and update labels
            across{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatCount(batchPlan.totalBatches)}
            </span>{" "}
            API calls (~{batchPlan.estimatedSeconds.toFixed(1)}s).
          </DialogDescription>

          <div className="mt-4 space-y-2 rounded-md border border-border bg-secondary/40 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Age cutoff</span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                &gt; {formatCount(olderThanDays)} days
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Label update</span>
              <code className="font-mono text-foreground">{labelSummary}</code>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Safety</span>
              <span className="text-foreground">
                {actionMeta.destructive
                  ? "Recoverable from Gmail Trash for 30 days"
                  : "No emails are deleted"}
              </span>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={actionMeta.destructive ? "destructive" : "default"}
              onClick={handleExecuteConfirmed}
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
  active,
  onButton = false,
}: {
  action: AgeCleanActionId;
  active: boolean;
  onButton?: boolean;
}) {
  const cls = onButton
    ? "h-4 w-4 shrink-0"
    : cn(
        "h-4 w-4 shrink-0",
        active
          ? action === "TRASH"
            ? "text-[#B91C1C]"
            : "text-[#0F766E]"
          : "text-muted-foreground"
      );
  if (action === "MARK_READ") return <MailCheck className={cls} />;
  if (action === "ARCHIVE") return <Archive className={cls} />;
  return <Trash2 className={cls} />;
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
          "mt-1 truncate font-mono text-xl font-semibold tabular-nums tracking-tight",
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

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Inbox,
  MailCheck,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  calculateBatchPlan,
  formatCount,
  getBatchSize,
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  UNREAD_LABEL,
  UNREAD_QUERY,
} from "@/lib/batchPlan";

type WorkbenchPhase = "idle" | "previewed" | "running" | "completed" | "empty" | "error";

interface ScenarioOption {
  id: string;
  label: string;
  unreadCount: number;
  simulateError?: boolean;
}

const SCENARIOS: ScenarioOption[] = [
  { id: "sample-cluttered", label: "14,280 unread", unreadCount: 14280 },
  { id: "sample-clean", label: "0 unread (clean)", unreadCount: 0 },
  { id: "sample-error", label: "Simulate API limit", unreadCount: 3400, simulateError: true },
];

export function CleanupWorkbench() {
  const [scenarioId, setScenarioId] = useState<string>(SCENARIOS[0].id);
  const [unreadCount, setUnreadCount] = useState<number>(SCENARIOS[0].unreadCount);
  const [phase, setPhase] = useState<WorkbenchPhase>("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [currentBatch, setCurrentBatch] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  const activeScenario = SCENARIOS.find((item) => item.id === scenarioId) ?? SCENARIOS[0];
  const plan = calculateBatchPlan(unreadCount);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function handleSelectScenario(next: ScenarioOption) {
    clearTimer();
    setScenarioId(next.id);
    setUnreadCount(next.unreadCount);
    setCurrentBatch(0);
    setProcessedCount(0);
    setElapsedMs(0);
    setErrorMessage(null);
    setPhase(next.unreadCount === 0 ? "empty" : "idle");
  }

  function handlePreview() {
    clearTimer();
    setErrorMessage(null);
    if (unreadCount === 0) {
      setPhase("empty");
      return;
    }
    setPhase("previewed");
  }

  function handleReset() {
    clearTimer();
    setUnreadCount(activeScenario.unreadCount);
    setCurrentBatch(0);
    setProcessedCount(0);
    setElapsedMs(0);
    setErrorMessage(null);
    setPhase(activeScenario.unreadCount === 0 ? "empty" : "idle");
  }

  function handleStartExecution() {
    setConfirmOpen(false);
    clearTimer();

    if (plan.totalBatches === 0) {
      setPhase("empty");
      return;
    }

    const startedAt = performance.now();
    setPhase("running");
    setCurrentBatch(0);
    setProcessedCount(0);
    setErrorMessage(null);

    let batch = 1;
    let processedSoFar = 0;

    const stepBatch = () => {
      // Simulate Gmail 429 rate-limit failure on batch 2 when testing error handling.
      if (activeScenario.simulateError && batch === 2) {
        setPhase("error");
        setErrorMessage(
          "Gmail API returned 429 Too Many Requests during batch 2. Wait 30 seconds and retry."
        );
        return;
      }

      const chunkSize = getBatchSize(batch, plan.totalMessages);
      processedSoFar += chunkSize;
      setCurrentBatch(batch);
      setProcessedCount(processedSoFar);

      if (batch >= plan.totalBatches) {
        setElapsedMs(Math.round(performance.now() - startedAt));
        setUnreadCount(0);
        setPhase("completed");
        return;
      }

      batch += 1;
      timerRef.current = window.setTimeout(stepBatch, 140);
    };

    timerRef.current = window.setTimeout(stepBatch, 140);
  }

  function handleCancelRun() {
    clearTimer();
    setPhase("previewed");
  }

  const progressPercent =
    plan.totalMessages > 0 ? Math.min(100, Math.round((processedCount / plan.totalMessages) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-sm font-medium text-foreground">Interactive Preview Mode</p>
          <p className="text-xs text-muted-foreground">
            Simulates <span className="font-mono text-foreground">MarkReadService</span> locally with
            sample counts. No Gmail account is modified here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sample inbox states">
          {SCENARIOS.map((option) => {
            const active = option.id === scenarioId;
            return (
              <Button
                key={option.id}
                type="button"
                size="sm"
                variant={active ? "secondary" : "outline"}
                onClick={() => handleSelectScenario(option)}
                className={active ? "border border-[#0F766E]/40 font-semibold" : ""}
              >
                {option.label}
              </Button>
            );
          })}
        </div>
      </div>

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Mark Unread Emails as Read</CardTitle>
                <StatusBadge phase={phase} />
              </div>
              <CardDescription>
                Queries <code className="font-mono text-xs text-foreground">{UNREAD_QUERY}</code> and
                removes the <code className="font-mono text-xs text-foreground">{UNREAD_LABEL}</code>{" "}
                label in batches of{" "}
                <span className="font-mono text-xs tabular-nums text-foreground">
                  {formatCount(MAX_BATCH_SIZE)}
                </span>{" "}
                message IDs.
              </CardDescription>
            </div>

            <div className="rounded-md border border-border bg-secondary px-2.5 py-1 font-mono text-xs text-foreground">
              query: {UNREAD_QUERY}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricBlock
              label="Unread messages"
              value={phase === "completed" ? "0" : formatCount(plan.totalMessages)}
              detail={
                phase === "completed"
                  ? `${formatCount(processedCount)} marked read`
                  : `${formatCount(plan.listPages)} list pages (${MAX_PAGE_SIZE}/page)`
              }
            />
            <MetricBlock
              label="Batch API calls"
              value={
                phase === "running"
                  ? `${currentBatch} / ${plan.totalBatches}`
                  : formatCount(plan.totalBatches)
              }
              detail={`Up to ${formatCount(MAX_BATCH_SIZE)} IDs per call`}
            />
            <MetricBlock
              label={phase === "completed" ? "Elapsed time" : "Estimated runtime"}
              value={
                phase === "completed"
                  ? `${(elapsedMs / 1000).toFixed(1)}s`
                  : `~${plan.estimatedSeconds.toFixed(1)}s`
              }
              detail="Includes 300ms pause between batches"
            />
          </div>

          <AnimatePresence mode="wait">
            {phase === "previewed" && (
              <motion.div
                key="dry-run-box"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="rounded-md border border-[#B45309]/30 bg-[#B45309]/5 p-4 text-sm"
              >
                <p className="font-medium text-foreground">Dry-run plan ready</p>
                <p className="mt-1 text-muted-foreground">
                  <span className="font-mono tabular-nums text-foreground">
                    {formatCount(plan.totalMessages)}
                  </span>{" "}
                  messages will lose the{" "}
                  <span className="font-mono text-foreground">{UNREAD_LABEL}</span> label across{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {formatCount(plan.totalBatches)}
                  </span>{" "}
                  requests. No messages are deleted or archived.
                </p>
              </motion.div>
            )}

            {phase === "running" && (
              <motion.div
                key="running-box"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="space-y-3 rounded-md border border-border bg-secondary/60 p-4"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    Updating batch{" "}
                    <span className="font-mono tabular-nums">
                      {currentBatch} of {plan.totalBatches}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {formatCount(processedCount)} / {formatCount(plan.totalMessages)} ({progressPercent}
                    %)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                  <motion.div
                    className="h-full bg-primary"
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPercent}%` }}
                    transition={{ duration: 0.14, ease: "easeOut" }}
                  />
                </div>
              </motion.div>
            )}

            {phase === "completed" && (
              <motion.div
                key="completed-box"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="flex items-start gap-3 rounded-md border border-[#15803D]/30 bg-[#15803D]/5 p-4 text-sm"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <div>
                  <p className="font-medium text-foreground">
                    Marked{" "}
                    <span className="font-mono tabular-nums">{formatCount(processedCount)}</span>{" "}
                    emails as read in{" "}
                    <span className="font-mono tabular-nums">
                      {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                    .
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    All matched message IDs had the{" "}
                    <span className="font-mono text-foreground">{UNREAD_LABEL}</span> label removed.
                  </p>
                </div>
              </motion.div>
            )}

            {phase === "empty" && (
              <motion.div
                key="empty-box"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="flex items-start gap-3 rounded-md border border-border bg-secondary/50 p-4 text-sm"
              >
                <Inbox className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <p className="font-medium text-foreground">No unread emails found</p>
                  <p className="mt-1 text-muted-foreground">
                    The <span className="font-mono text-foreground">{UNREAD_QUERY}</span> query
                    returned 0 messages, so no batch calls are needed.
                  </p>
                </div>
              </motion.div>
            )}

            {phase === "error" && errorMessage && (
              <motion.div
                key="error-box"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                role="alert"
                className="flex items-start gap-3 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/5 p-4 text-sm"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                <div>
                  <p className="font-medium text-foreground">Batch run stopped early</p>
                  <p className="mt-1 text-muted-foreground">{errorMessage}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-3">
              {phase === "idle" && (
                <Button type="button" onClick={handlePreview}>
                  <Eye className="h-4 w-4" />
                  Preview Cleanup
                </Button>
              )}

              {phase === "previewed" && (
                <>
                  <Button type="button" onClick={() => setConfirmOpen(true)}>
                    <MailCheck className="h-4 w-4" />
                    Mark All Read
                  </Button>
                  <Button type="button" variant="outline" onClick={handleReset}>
                    Reset
                  </Button>
                </>
              )}

              {phase === "running" && (
                <Button type="button" variant="outline" onClick={handleCancelRun}>
                  Cancel Run
                </Button>
              )}

              {(phase === "completed" || phase === "empty") && (
                <Button type="button" variant="outline" onClick={handleReset}>
                  <RotateCcw className="h-4 w-4" />
                  {phase === "completed" ? "Undo Preview" : "Reset Preview"}
                </Button>
              )}

              {phase === "error" && (
                <>
                  <Button type="button" onClick={handleStartExecution}>
                    Retry Batch Run
                  </Button>
                  <Button type="button" variant="outline" onClick={handleReset}>
                    Reset
                  </Button>
                </>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Scope:{" "}
              <span className="font-mono text-foreground">gmail.modify</span>
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="rounded-lg border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E]" />
          <div className="space-y-2 text-sm">
            <p className="font-medium text-foreground">Header-only access and local execution</p>
            <p className="text-muted-foreground">
              InboxZero requests{" "}
              <code className="font-mono text-xs text-foreground">{GMAIL_MODIFY_SCOPE}</code> only
              to list matching message IDs and remove the{" "}
              <code className="font-mono text-xs text-foreground">{UNREAD_LABEL}</code> label.
              Message bodies, attachments, and contacts are never read or stored.
            </p>
          </div>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogTitle>Confirm bulk label update</DialogTitle>
          <DialogDescription>
            This removes the <span className="font-mono text-foreground">{UNREAD_LABEL}</span>{" "}
            label from{" "}
            <span className="font-mono tabular-nums font-medium text-foreground">
              {formatCount(plan.totalMessages)}
            </span>{" "}
            messages across{" "}
            <span className="font-mono tabular-nums font-medium text-foreground">
              {formatCount(plan.totalBatches)}
            </span>{" "}
            batches. No emails are deleted.
          </DialogDescription>
          <div className="mt-6 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleStartExecution}>
              Mark {formatCount(plan.totalMessages)} Read
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MetricBlock({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-md border border-border bg-secondary/40 p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function StatusBadge({ phase }: { phase: WorkbenchPhase }) {
  switch (phase) {
    case "idle":
      return <Badge variant="neutral">Ready</Badge>;
    case "previewed":
      return <Badge variant="warning">Dry-run ready</Badge>;
    case "running":
      return <Badge variant="accent">Running batches</Badge>;
    case "completed":
      return <Badge variant="success">Completed</Badge>;
    case "empty":
      return <Badge variant="success">Inbox clean</Badge>;
    case "error":
      return <Badge variant="error">Stopped on error</Badge>;
  }
}

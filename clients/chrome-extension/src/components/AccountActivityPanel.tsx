import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCount, GMAIL_MODIFY_SCOPE, MAX_BATCH_SIZE, PAUSE_BETWEEN_BATCHES_MS } from "@/lib/batchPlan";
import {
  formatRelativeTime,
  summarizeRunHistory,
  type RunHistoryEntry,
} from "@/lib/runHistory";
import { cn } from "@/lib/utils";

export type AuthConnectionState = "checking" | "connected" | "disconnected" | "preview";

interface AccountActivityPanelProps {
  inExtension: boolean;
  authState: AuthConnectionState;
  authBusy: boolean;
  authError: string | null;
  history: RunHistoryEntry[];
  onRefreshAuth: () => void;
  onConnectOAuth: () => void;
  onDisconnectOAuth: () => void;
  onClearHistory: () => void;
}

export function AccountActivityPanel({
  inExtension,
  authState,
  authBusy,
  authError,
  history,
  onRefreshAuth,
  onConnectOAuth,
  onDisconnectOAuth,
  onClearHistory,
}: AccountActivityPanelProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const summary = useMemo(() => summarizeRunHistory(history), [history]);

  const statusBadge = (() => {
    if (!inExtension || authState === "preview") {
      return <Badge variant="neutral">Browser Preview</Badge>;
    }
    if (authState === "checking") {
      return <Badge variant="neutral">Checking</Badge>;
    }
    if (authState === "connected") {
      return (
        <span className="inline-flex items-center rounded-md border border-[#15803D]/30 bg-[#15803D]/10 px-2 py-0.5 text-[11px] font-medium text-[#166534]">
          Connected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-md border border-[#B45309]/30 bg-[#B45309]/10 px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
        Not connected
      </span>
    );
  })();

  return (
    <div className="flex flex-col">
      {/* OAuth & Scope Section */}
      <section className="space-y-2.5 border-b border-border bg-secondary/40 px-4 py-3">
        <div className="rounded-md border border-border bg-card p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
                <KeyRound className="h-3.5 w-3.5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">Google OAuth Status</p>
                <p className="text-[11px] text-muted-foreground">
                  {inExtension
                    ? "Chrome Identity token cache"
                    : "Standalone preview without Chrome Identity"}
                </p>
              </div>
            </div>
            {statusBadge}
          </div>

          {authError && (
            <div
              role="alert"
              className="mt-2.5 flex items-start gap-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-2.5 py-2 text-[11px] text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {inExtension ? (
            <div className="mt-2.5 flex items-center gap-2">
              {authState === "connected" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={authBusy}
                  onClick={onDisconnectOAuth}
                  className="flex-1"
                >
                  Clear Token
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={authBusy}
                  onClick={onConnectOAuth}
                  className="flex-1"
                >
                  {authBusy ? "Connecting..." : "Connect Gmail"}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={authBusy}
                onClick={onRefreshAuth}
                aria-label="Check OAuth connection"
                title="Check OAuth connection"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", authBusy && "animate-spin")} />
                Check
              </Button>
            </div>
          ) : (
            <p className="mt-2.5 rounded-md border border-border bg-secondary/60 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
              Load <code className="font-mono text-foreground">clients/chrome-extension/dist</code>{" "}
              in <code className="font-mono text-foreground">chrome://extensions</code> with your
              OAuth client ID in <code className="font-mono text-foreground">manifest.json</code>{" "}
              to run live batches.
            </p>
          )}
        </div>

        <div className="rounded-md border border-border bg-card px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">OAuth scope</span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {formatCount(MAX_BATCH_SIZE)} IDs/call · {PAUSE_BETWEEN_BATCHES_MS}ms pause
            </span>
          </div>
          <code className="mt-1 block truncate font-mono text-[11px] text-foreground" title={GMAIL_MODIFY_SCOPE}>
            {GMAIL_MODIFY_SCOPE}
          </code>
        </div>
      </section>

      {/* Run History KPI Strip */}
      <section className="border-b border-border px-4 py-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">Logged runs</p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground">
              {formatCount(summary.totalRuns)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {formatCount(summary.liveRuns)} live · {formatCount(summary.previewRuns)} preview
            </p>
          </div>
          <div className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">Emails marked read</p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F766E]">
              {formatCount(summary.totalProcessed)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
              Stored locally (max 20)
            </p>
          </div>
        </div>
      </section>

      {/* Persisted Run Ledger */}
      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px]">
          <span className="font-medium text-foreground">Recent batch runs</span>
          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1 rounded font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="h-3 w-3" />
              Clear History
            </button>
          )}
        </div>

        {confirmClear && (
          <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/60 px-4 py-2 text-xs">
            <span className="text-foreground">Clear all {formatCount(history.length)} saved runs?</span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
              >
                Confirm
              </Button>
            </div>
          </div>
        )}

        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-9 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <History className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">No runs recorded yet</p>
            <p className="mt-1 max-w-[260px] text-[11px] leading-relaxed text-muted-foreground">
              Execute a preview or live batch in Cleanup to keep a local log of queries and counts.
            </p>
          </div>
        ) : (
          <ul
            className="max-h-[212px] divide-y divide-border overflow-y-auto"
            aria-label="Recent batch runs"
          >
            {history.map((entry) => (
              <li key={entry.id} className="space-y-1 px-4 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {entry.status === "completed" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B91C1C]" />
                    )}
                    <Badge variant={entry.mode === "live" ? "accent" : "neutral"} className="px-1.5 py-0 text-[10px]">
                      {entry.mode === "live" ? "Live" : "Preview"}
                    </Badge>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      {formatRelativeTime(entry.timestampIso)}
                    </span>
                  </div>

                  <div className="text-right font-mono text-[11px] tabular-nums">
                    {entry.status === "completed" ? (
                      <span className="font-semibold text-foreground">
                        {formatCount(entry.processedCount)} read · {entry.elapsedSec}s
                      </span>
                    ) : (
                      <span className="font-medium text-[#991B1B]">Failed</span>
                    )}
                  </div>
                </div>

                <code
                  className="block truncate rounded bg-secondary/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                  title={entry.query}
                >
                  {entry.query}
                </code>

                {entry.error && (
                  <p className="text-[10px] leading-snug text-[#991B1B]">{entry.error}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="flex items-center gap-1.5 border-t border-border bg-card px-4 py-2.5 text-[11px] text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
        <span>Run logs stay in local browser storage. Never sent to external servers.</span>
      </footer>
    </div>
  );
}

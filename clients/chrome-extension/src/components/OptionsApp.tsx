import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  GMAIL_MODIFY_SCOPE,
  MAX_BATCH_SIZE,
  MAX_PAGE_SIZE,
  type AgeFilter,
} from "@/lib/batchPlan";
import { isExtensionRuntime, pingExtensionConnection } from "@/lib/extensionBridge";
import {
  buildOAuthManifestSnippet,
  DEFAULT_EXTENSION_SETTINGS,
  inspectManifestOAuth,
  loadExtensionSettings,
  MAX_BATCH_PAUSE_MS,
  MAX_SAMPLE_LIMIT,
  MIN_BATCH_PAUSE_MS,
  MIN_SAMPLE_LIMIT,
  normalizeSettings,
  resetExtensionSettings,
  saveExtensionSettings,
  type ExtensionSettings,
  type ManifestLike,
} from "@/lib/extensionSettings";
import { cn } from "@/lib/utils";

const AGE_OPTIONS: Array<{ value: AgeFilter; label: string }> = [
  { value: "all", label: "Any age" },
  { value: "30d", label: "> 30d" },
  { value: "90d", label: "> 90d" },
  { value: "365d", label: "> 1y" },
];

type ConnectionCheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "connected" }
  | { status: "signed_out" }
  | { status: "preview" }
  | { status: "error"; message: string };

function readManifestSnapshot(): ManifestLike | null {
  if (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.getManifest === "function"
  ) {
    return chrome.runtime.getManifest() as ManifestLike;
  }
  return {
    version: "0.1.0",
    permissions: ["identity", "storage"],
  };
}

export function OptionsApp() {
  const inExtension = useMemo(() => isExtensionRuntime(), []);
  const manifest = useMemo(() => readManifestSnapshot(), []);
  const oauthStatus = useMemo(() => inspectManifestOAuth(manifest), [manifest]);
  const manifestSnippet = useMemo(() => buildOAuthManifestSnippet(), []);

  const [savedSettings, setSavedSettings] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [draft, setDraft] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [connectionState, setConnectionState] = useState<ConnectionCheckState>({ status: "idle" });
  const [showSnippet, setShowSnippet] = useState(!oauthStatus.readyForLiveMode);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  useEffect(() => {
    let mounted = true;
    loadExtensionSettings()
      .then((loaded) => {
        if (!mounted) return;
        setSavedSettings(loaded);
        setDraft(loaded);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setSettingsError(
          err instanceof Error ? err.message : "Could not load saved extension settings."
        );
      })
      .finally(() => {
        if (mounted) setLoadingSettings(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const isDirty =
    draft.defaultAge !== savedSettings.defaultAge ||
    draft.protectStarredByDefault !== savedSettings.protectStarredByDefault ||
    draft.requireTrashConfirmation !== savedSettings.requireTrashConfirmation ||
    draft.dryRunSampleLimit !== savedSettings.dryRunSampleLimit ||
    draft.batchPauseMs !== savedSettings.batchPauseMs;

  const sampleBatchDelaySeconds = useMemo(() => {
    const pausesForTenThousand = 9;
    return ((pausesForTenThousand * draft.batchPauseMs) / 1000).toFixed(1);
  }, [draft.batchPauseMs]);

  async function handleTestConnection() {
    setConnectionState({ status: "checking" });
    try {
      const result = await pingExtensionConnection();
      if (!result.inExtension) {
        setConnectionState({ status: "preview" });
        return;
      }
      setConnectionState({ status: result.connected ? "connected" : "signed_out" });
    } catch (err: unknown) {
      setConnectionState({
        status: "error",
        message: err instanceof Error ? err.message : "Failed to reach background service worker.",
      });
    }
  }

  async function handleCopySnippet() {
    try {
      await navigator.clipboard.writeText(manifestSnippet);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      setSettingsError("Clipboard write was blocked by the browser.");
    }
  }

  async function handleSavePreferences(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveNotice(null);
    setSettingsError(null);

    try {
      const saved = await saveExtensionSettings(draft);
      setSavedSettings(saved);
      setDraft(saved);
      setSaveNotice("Preferences saved.");
    } catch (err: unknown) {
      setSettingsError(
        err instanceof Error ? err.message : "Could not save preferences."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDefaults() {
    setSaving(true);
    setSaveNotice(null);
    setSettingsError(null);
    try {
      const reset = await resetExtensionSettings();
      setSavedSettings(reset);
      setDraft(reset);
      setSaveNotice("Restored default preferences.");
    } catch (err: unknown) {
      setSettingsError(
        err instanceof Error ? err.message : "Could not reset preferences."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground"
              >
                0
              </div>
              <div>
                <h1 className="text-base font-semibold tracking-tight text-foreground">
                  InboxZero Extension Options
                </h1>
                <p className="text-xs text-muted-foreground">
                  OAuth readiness, cleanup defaults, and rate-limit safety settings
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge variant={inExtension ? "accent" : "neutral"} className="font-mono">
                {inExtension ? "Chrome Extension" : "Browser Preview"}
              </Badge>
              <Badge variant="neutral" className="font-mono tabular-nums">
                v{manifest?.version ?? "0.1.0"}
              </Badge>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
          {/* Card 1: OAuth & Manifest Diagnostics */}
          <section
            aria-labelledby="oauth-heading"
            className="rounded-lg border border-border bg-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#0F766E]" />
                <div>
                  <h2 id="oauth-heading" className="text-sm font-semibold text-foreground">
                    Google OAuth &amp; Manifest Status
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Live Gmail mode uses <code className="font-mono">chrome.identity</code> with{" "}
                    <code className="font-mono">gmail.modify</code>.
                  </p>
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={handleTestConnection}
                disabled={connectionState.status === "checking"}
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    connectionState.status === "checking" && "animate-spin"
                  )}
                />
                {connectionState.status === "checking" ? "Checking..." : "Test Connection"}
              </Button>
            </div>

            <div className="space-y-4 px-4 py-4 sm:px-6">
              <dl className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-border bg-secondary/40 p-3">
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    OAuth Client ID
                  </dt>
                  <dd className="mt-1 flex items-center gap-1.5 font-mono text-xs font-medium text-foreground">
                    {oauthStatus.hasClientId ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                        <span className="truncate" title={oauthStatus.clientIdPreview ?? undefined}>
                          {oauthStatus.clientIdPreview}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                        <span>Not configured</span>
                      </>
                    )}
                  </dd>
                </div>

                <div className="rounded-md border border-border bg-secondary/40 p-3">
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    Required Scope
                  </dt>
                  <dd className="mt-1 flex items-center gap-1.5 font-mono text-xs font-medium text-foreground">
                    {oauthStatus.hasModifyScope ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                        <span>gmail.modify</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                        <span>Missing in manifest</span>
                      </>
                    )}
                  </dd>
                </div>

                <div className="rounded-md border border-border bg-secondary/40 p-3">
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    Token Status
                  </dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-foreground">
                    {connectionState.status === "idle" && "Not checked yet"}
                    {connectionState.status === "checking" && "Querying worker..."}
                    {connectionState.status === "connected" && (
                      <span className="text-[#166534]">Token ready</span>
                    )}
                    {connectionState.status === "signed_out" && (
                      <span className="text-[#B45309]">Sign-in required</span>
                    )}
                    {connectionState.status === "preview" && "Preview mode"}
                    {connectionState.status === "error" && (
                      <span className="text-[#991B1B]">Check failed</span>
                    )}
                  </dd>
                </div>
              </dl>

              {connectionState.status === "preview" && (
                <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                  Running outside Chrome extension runtime. Build{" "}
                  <code className="font-mono text-foreground">clients/chrome-extension/dist</code>{" "}
                  and load it unpacked via <code className="font-mono text-foreground">chrome://extensions</code>{" "}
                  to test live Google OAuth.
                </p>
              )}

              {connectionState.status === "error" && (
                <p
                  role="alert"
                  className="rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-3 py-2 text-xs text-[#991B1B]"
                >
                  {connectionState.message}
                </p>
              )}

              <div className="rounded-md border border-border bg-secondary/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-foreground">
                    {oauthStatus.readyForLiveMode
                      ? "Manifest OAuth block is configured."
                      : "Add your Google Chrome App OAuth client ID to public/manifest.json for live mode:"}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowSnippet((prev) => !prev)}
                    >
                      {showSnippet ? "Hide Snippet" : "Show Snippet"}
                    </Button>
                    {showSnippet && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleCopySnippet}
                      >
                        {copiedSnippet ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#15803D]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Snippet
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>

                {showSnippet && (
                  <pre className="mt-2.5 overflow-x-auto rounded border border-border bg-card p-3 font-mono text-[11px] leading-relaxed text-foreground">
                    {manifestSnippet}
                  </pre>
                )}
              </div>
            </div>
          </section>

          {/* Card 2: Cleanup Defaults & Rate-Limit Safety */}
          <section
            aria-labelledby="preferences-heading"
            className="rounded-lg border border-border bg-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-4 sm:px-6">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#0F766E]" />
                <div>
                  <h2 id="preferences-heading" className="text-sm font-semibold text-foreground">
                    Default Cleanup &amp; Batch Safety
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Applied when opening the popup and saved locally in{" "}
                    <code className="font-mono">
                      {inExtension ? "chrome.storage.local" : "localStorage"}
                    </code>
                    .
                  </p>
                </div>
              </div>

              {isDirty && (
                <Badge variant="warning" className="font-mono">
                  Unsaved changes
                </Badge>
              )}
            </div>

            <form onSubmit={handleSavePreferences} className="space-y-5 px-4 py-4 sm:px-6">
              {loadingSettings ? (
                <p className="text-xs text-muted-foreground">Loading preferences...</p>
              ) : (
                <>
                  {/* Default Age Filter */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-medium text-foreground">Default age filter</p>
                      <p className="text-[11px] text-muted-foreground">
                        Pre-selected age threshold when the popup opens.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Default age filter">
                      {AGE_OPTIONS.map((opt) => {
                        const active = draft.defaultAge === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setSaveNotice(null);
                              setDraft((prev) => ({ ...prev, defaultAge: opt.value }));
                            }}
                            aria-pressed={active}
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
                  </div>

                  {/* Safety Toggles */}
                  <div className="space-y-3 border-t border-border pt-4">
                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-border bg-secondary/25 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium text-foreground">
                          Protect starred messages (<code className="font-mono">-is:starred</code>)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Excludes starred emails from bulk mark-read queries by default.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.protectStarredByDefault}
                        onChange={(e) => {
                          setSaveNotice(null);
                          setDraft((prev) => ({
                            ...prev,
                            protectStarredByDefault: e.target.checked,
                          }));
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-[#0F766E]"
                      />
                    </label>

                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-md border border-border bg-secondary/25 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium text-foreground">
                          Require explicit confirmation before Trash or Delete
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Shows message counts and batch estimates before any destructive call runs.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.requireTrashConfirmation}
                        onChange={(e) => {
                          setSaveNotice(null);
                          setDraft((prev) => ({
                            ...prev,
                            requireTrashConfirmation: e.target.checked,
                          }));
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-[#0F766E]"
                      />
                    </label>
                  </div>

                  {/* Numeric Thresholds */}
                  <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="dry-run-sample-limit"
                        className="block text-xs font-medium text-foreground"
                      >
                        Dry-run sample limit
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="dry-run-sample-limit"
                          type="number"
                          min={MIN_SAMPLE_LIMIT}
                          max={MAX_SAMPLE_LIMIT}
                          value={draft.dryRunSampleLimit}
                          onChange={(e) => {
                            setSaveNotice(null);
                            const parsed = Number(e.target.value);
                            setDraft((prev) =>
                              normalizeSettings({
                                ...prev,
                                dryRunSampleLimit: Number.isNaN(parsed)
                                  ? MIN_SAMPLE_LIMIT
                                  : parsed,
                              })
                            );
                          }}
                          className="h-9 w-24 rounded-md border border-border bg-card px-2.5 font-mono text-xs tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {MIN_SAMPLE_LIMIT}–{MAX_SAMPLE_LIMIT} headers
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Matches <code className="font-mono">DryRunService</code> default of 5 samples.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="batch-pause-ms"
                        className="block text-xs font-medium text-foreground"
                      >
                        Pause between {MAX_BATCH_SIZE.toLocaleString("en-US")}-ID batches
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="batch-pause-ms"
                          type="number"
                          min={MIN_BATCH_PAUSE_MS}
                          max={MAX_BATCH_PAUSE_MS}
                          step={50}
                          value={draft.batchPauseMs}
                          onChange={(e) => {
                            setSaveNotice(null);
                            const parsed = Number(e.target.value);
                            setDraft((prev) =>
                              normalizeSettings({
                                ...prev,
                                batchPauseMs: Number.isNaN(parsed) ? 0 : parsed,
                              })
                            );
                          }}
                          className="h-9 w-24 rounded-md border border-border bg-card px-2.5 font-mono text-xs tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          ms (0–{MAX_BATCH_PAUSE_MS})
                        </span>
                      </div>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        10,000 emails = 10 batches · {sampleBatchDelaySeconds}s pause overhead
                      </p>
                    </div>
                  </div>
                </>
              )}

              <AnimatePresence>
                {settingsError && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    role="alert"
                    className="flex items-center gap-2 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-3 py-2 text-xs text-[#991B1B]"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{settingsError}</span>
                  </motion.div>
                )}

                {saveNotice && !settingsError && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    role="status"
                    className="flex items-center gap-2 rounded-md border border-[#15803D]/30 bg-[#15803D]/10 px-3 py-2 text-xs text-[#166534]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{saveNotice}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loadingSettings || saving}
                  onClick={handleResetDefaults}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={loadingSettings || saving || !isDirty}
                >
                  {saving ? "Saving..." : "Save Preferences"}
                </Button>
              </div>
            </form>
          </section>

          {/* Card 3: Header-Only Privacy & Scope Disclosure */}
          <section
            aria-labelledby="privacy-heading"
            className="rounded-lg border border-border bg-card px-4 py-4 sm:px-6"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
              <h2 id="privacy-heading" className="text-sm font-semibold text-foreground">
                Header-Only Data Access
              </h2>
            </div>

            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              <li>
                • Fetches message IDs in pages of{" "}
                <span className="font-mono tabular-nums text-foreground">{MAX_PAGE_SIZE}</span>{" "}
                and modifies labels in chunks of{" "}
                <span className="font-mono tabular-nums text-foreground">
                  {MAX_BATCH_SIZE.toLocaleString("en-US")}
                </span>
                .
              </li>
              <li>
                • Requests only <code className="font-mono text-foreground">{GMAIL_MODIFY_SCOPE}</code>{" "}
                to apply or remove labels. Message bodies and attachments stay in Gmail.
              </li>
              <li>
                • Preferences and OAuth tokens remain in your local browser profile with zero
                third-party tracking.
              </li>
            </ul>
          </section>
        </main>
      </div>
    </MotionConfig>
  );
}

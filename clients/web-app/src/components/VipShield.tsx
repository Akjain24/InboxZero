import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DEFAULT_SHIELD_GUARDS,
  INITIAL_WHITELIST_RULES,
  SAMPLE_SHIELD_EMAILS,
} from "@/data/sampleWhitelist";
import { formatCount } from "@/lib/batchPlan";
import {
  buildExclusionQuery,
  evaluateEmailProtection,
  normalizeRulePattern,
  summarizeShieldCoverage,
  type ShieldGuards,
  type WhitelistRule,
  type WhitelistRuleType,
} from "@/lib/vipShield";
import { cn } from "@/lib/utils";

const RULE_TYPE_OPTIONS: Array<{
  value: WhitelistRuleType;
  label: string;
  placeholder: string;
}> = [
  { value: "sender", label: "Sender", placeholder: "e.g. payroll@company.com" },
  { value: "domain", label: "Domain", placeholder: "e.g. hdfcbank.net" },
  { value: "keyword", label: "Subject keyword", placeholder: "e.g. Flight or Invoice" },
];

type PreviewFilter = "all" | "protected" | "unprotected";

export function VipShield() {
  const [rules, setRules] = useState<WhitelistRule[]>(INITIAL_WHITELIST_RULES);
  const [guards, setGuards] = useState<ShieldGuards>(DEFAULT_SHIELD_GUARDS);
  const [newRuleType, setNewRuleType] = useState<WhitelistRuleType>("sender");
  const [newPattern, setNewPattern] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [ruleTypeFilter, setRuleTypeFilter] = useState<WhitelistRuleType | "all">("all");
  const [ruleSearch, setRuleSearch] = useState("");
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>("all");
  const [copiedQuery, setCopiedQuery] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const coverage = useMemo(
    () => summarizeShieldCoverage(SAMPLE_SHIELD_EMAILS, rules, guards),
    [rules, guards]
  );

  const exclusionQuery = useMemo(() => buildExclusionQuery(rules, guards), [rules, guards]);

  const visibleRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return rules.filter((rule) => {
      if (ruleTypeFilter !== "all" && rule.type !== ruleTypeFilter) return false;
      if (q.length > 0 && !rule.pattern.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rules, ruleTypeFilter, ruleSearch]);

  const evaluatedEmails = useMemo(() => {
    return SAMPLE_SHIELD_EMAILS.map((email) => ({
      email,
      evaluation: evaluateEmailProtection(email, rules, guards),
    })).filter(({ evaluation }) => {
      if (previewFilter === "protected") return evaluation.protected;
      if (previewFilter === "unprotected") return !evaluation.protected;
      return true;
    });
  }, [rules, guards, previewFilter]);

  function addRule(type: WhitelistRuleType, rawValue: string) {
    const parsed = normalizeRulePattern(type, rawValue);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    const exists = rules.some(
      (r) => r.type === type && r.pattern.toLowerCase() === parsed.pattern.toLowerCase()
    );
    if (exists) {
      setFormError(`Rule already exists for ${parsed.pattern}.`);
      return;
    }

    const nextRule: WhitelistRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      pattern: parsed.pattern,
      active: true,
    };

    setRules((prev) => [nextRule, ...prev]);
    setNewPattern("");
    setFormError(null);
  }

  function handleSubmitRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    addRule(newRuleType, newPattern);
  }

  function handleToggleRule(id: string) {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));
  }

  function handleRemoveRule(id: string) {
    setRules((prev) => prev.filter((r) => r.id !== id));
  }

  function handleToggleGuard(key: keyof ShieldGuards) {
    setGuards((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleProtectSenderFromPreview(senderEmail: string) {
    const normalized = senderEmail.toLowerCase();
    const existing = rules.find(
      (r) => r.type === "sender" && r.pattern.toLowerCase() === normalized
    );
    if (existing) {
      if (!existing.active) {
        handleToggleRule(existing.id);
      }
      return;
    }
    setRules((prev) => [
      {
        id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: "sender",
        pattern: normalized,
        active: true,
      },
      ...prev,
    ]);
  }

  async function handleCopyQuery() {
    if (!exclusionQuery) return;
    try {
      await navigator.clipboard.writeText(exclusionQuery);
      setCopiedQuery(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedQuery(false), 1800);
    } catch {
      setCopiedQuery(false);
    }
  }

  function handleReset() {
    setRules(INITIAL_WHITELIST_RULES);
    setGuards(DEFAULT_SHIELD_GUARDS);
    setNewRuleType("sender");
    setNewPattern("");
    setFormError(null);
    setRuleTypeFilter("all");
    setRuleSearch("");
    setPreviewFilter("all");
  }

  const activePlaceholder =
    RULE_TYPE_OPTIONS.find((opt) => opt.value === newRuleType)?.placeholder ?? "";

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <section aria-label="VIP shield summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          label="Protected unread mail"
          value={formatCount(coverage.protectedUnread)}
          subtext={`Across ${formatCount(coverage.protectedClusters)} shielded sender clusters`}
          accent
        />
        <KpiCard
          label="Active shield rules"
          value={formatCount(coverage.activeRuleCount)}
          subtext={`${formatCount(rules.length)} total rules configured`}
        />
        <KpiCard
          label="Eligible for cleanup"
          value={formatCount(coverage.cleanableUnread)}
          subtext="Unread messages outside VIP protection"
        />
      </section>

      {/* Live Gmail exclusion query bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
              <p className="text-xs font-semibold text-foreground">
                Gmail exclusion query appended to bulk runs
              </p>
            </div>
            <p className="truncate rounded-md border border-border bg-secondary px-3 py-1.5 font-mono text-xs text-foreground">
              {exclusionQuery || "No exclusions active (all matched emails can be modified)"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!exclusionQuery}
              onClick={handleCopyQuery}
            >
              {copiedQuery ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Query
                </>
              )}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </Button>
          </div>
        </div>
      </Card>

      {/* Main split workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Global guards + Rule builder + Rules list */}
        <div className="space-y-6 lg:col-span-7">
          {/* Global Safety Guards */}
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Global safety guards</h2>
                <p className="text-xs text-muted-foreground">
                  Applied before any mark-read, archive, or attachment cleanup executes.
                </p>
              </div>
              <Badge variant="accent">Header-only</Badge>
            </div>

            <div className="divide-y divide-border rounded-md border border-border">
              <GuardToggleRow
                icon={<Star className="h-4 w-4 text-[#B45309]" aria-hidden="true" />}
                title="Protect starred emails"
                description="Excludes every starred message using -is:starred."
                enabled={guards.protectStarred}
                onToggle={() => handleToggleGuard("protectStarred")}
              />
              <GuardToggleRow
                icon={<Tag className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />}
                title="Protect Primary tab"
                description="Keeps personal and direct Primary inbox threads untouched (-category:primary)."
                enabled={guards.protectPrimary}
                onToggle={() => handleToggleGuard("protectPrimary")}
              />
              <GuardToggleRow
                icon={<Reply className="h-4 w-4 text-foreground" aria-hidden="true" />}
                title="Protect threads you replied to"
                description="Checks In-Reply-To headers so active conversations are never auto-cleared."
                enabled={guards.protectRepliedThreads}
                onToggle={() => handleToggleGuard("protectRepliedThreads")}
              />
            </div>
          </Card>

          {/* Whitelist Rule Builder & Table */}
          <Card className="p-5">
            <div className="mb-4">
              <h2 className="text-sm font-semibold text-foreground">Whitelist rules</h2>
              <p className="text-xs text-muted-foreground">
                Add exact sender addresses, domains, or subject keywords to shield permanently.
              </p>
            </div>

            <form onSubmit={handleSubmitRule} className="space-y-3" noValidate>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rule match type">
                {RULE_TYPE_OPTIONS.map((option) => {
                  const active = newRuleType === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setNewRuleType(option.value);
                        setFormError(null);
                      }}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]"
                          : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="vip-rule-input" className="sr-only">
                  Protection pattern
                </label>
                <input
                  id="vip-rule-input"
                  type="text"
                  value={newPattern}
                  onChange={(e) => {
                    setNewPattern(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={activePlaceholder}
                  aria-invalid={formError !== null}
                  aria-describedby={formError ? "vip-rule-error" : undefined}
                  className={cn(
                    "h-10 flex-1 rounded-md border bg-background px-3 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    formError ? "border-[#B91C1C]" : "border-border"
                  )}
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Rule
                </Button>
              </div>

              {formError && (
                <p id="vip-rule-error" role="alert" className="text-xs font-medium text-[#B91C1C]">
                  {formError}
                </p>
              )}
            </form>

            {/* Filter & Search bar */}
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter rules by type">
                {(["all", "sender", "domain", "keyword"] as const).map((typeKey) => {
                  const active = ruleTypeFilter === typeKey;
                  const label =
                    typeKey === "all"
                      ? "All"
                      : typeKey === "sender"
                        ? "Senders"
                        : typeKey === "domain"
                          ? "Domains"
                          : "Keywords";
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRuleTypeFilter(typeKey)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "bg-foreground text-background"
                          : "bg-secondary text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="relative sm:w-52">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                  placeholder="Filter rules..."
                  aria-label="Filter rules"
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Rules List */}
            {visibleRules.length === 0 ? (
              <div className="mt-4 rounded-md border border-dashed border-border bg-background p-6 text-center">
                <p className="text-sm font-medium text-foreground">No matching whitelist rules</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add a sender, domain, or keyword above, or clear your current filter.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-md border border-border bg-background">
                <AnimatePresence initial={false}>
                  {visibleRules.map((rule) => {
                    const matchedCount = coverage.ruleMatchCounts[rule.id] ?? 0;
                    return (
                      <motion.li
                        key={rule.id}
                        layout
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.15 }}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={rule.active ? "accent" : "neutral"}>
                              {rule.type}
                            </Badge>
                            <span
                              className={cn(
                                "truncate font-mono text-xs font-medium",
                                rule.active
                                  ? "text-foreground"
                                  : "text-muted-foreground line-through"
                              )}
                            >
                              {rule.type === "domain" ? `@${rule.pattern}` : rule.pattern}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {rule.active ? `${formatCount(matchedCount)} protected` : "Paused"}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleRule(rule.id)}
                            aria-label={
                              rule.active
                                ? `Pause rule ${rule.pattern}`
                                : `Resume rule ${rule.pattern}`
                            }
                            title={rule.active ? "Pause rule" : "Resume rule"}
                          >
                            {rule.active ? (
                              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRemoveRule(rule.id)}
                            aria-label={`Remove rule ${rule.pattern}`}
                            title="Remove rule"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />
                          </Button>
                        </div>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            )}
          </Card>
        </div>

        {/* Right: Dry-Run Shield Impact Preview */}
        <div className="lg:col-span-5">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Live shield preview</h2>
                <p className="text-xs text-muted-foreground">
                  Sample inbox headers evaluated against your active rules.
                </p>
              </div>
              <div className="flex gap-1 rounded-md border border-border bg-secondary p-0.5">
                {(["all", "protected", "unprotected"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={previewFilter === mode}
                    onClick={() => setPreviewFilter(mode)}
                    className={cn(
                      "rounded-sm px-2 py-1 text-[11px] font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      previewFilter === mode
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {evaluatedEmails.length === 0 ? (
              <div className="mt-4 rounded-md border border-dashed border-border bg-background p-6 text-center">
                <p className="text-sm font-medium text-foreground">No headers in this view</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Switch the filter back to All to inspect every sender cluster.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-md border border-border bg-background">
                {evaluatedEmails.map(({ email, evaluation }) => (
                  <li key={email.id} className="space-y-2 px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {email.senderName}
                          </span>
                          {email.starred && (
                            <Star
                              className="h-3 w-3 shrink-0 fill-[#B45309] text-[#B45309]"
                              aria-label="Starred"
                            />
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {email.senderEmail}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                          {formatCount(email.unreadCount)}
                        </span>
                        {evaluation.protected ? (
                          <Badge variant="success">
                            <Shield className="h-3 w-3" aria-hidden="true" />
                            Protected
                          </Badge>
                        ) : (
                          <Badge variant="neutral">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            Cleanable
                          </Badge>
                        )}
                      </div>
                    </div>

                    <p className="line-clamp-1 text-xs text-muted-foreground">{email.subject}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {evaluation.protected ? (
                        <p className="text-[11px] font-medium text-[#15803D]">
                          Matched: {evaluation.reasons.join(" · ")}
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] text-muted-foreground">
                            No active rule matched ({email.category})
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => handleProtectSenderFromPreview(email.senderEmail)}
                          >
                            <Shield className="h-3 w-3" aria-hidden="true" />
                            Protect sender
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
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

function GuardToggleRow({
  icon,
  title,
  description,
  enabled,
  onToggle,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 shrink-0">{icon}</div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={onToggle}
        className={cn(
          "relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          enabled
            ? "border-[#0F766E] bg-[#0F766E]"
            : "border-border bg-secondary"
        )}
      >
        <span className="sr-only">{title}</span>
        <span
          className={cn(
            "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
            enabled ? "translate-x-5" : "translate-x-1"
          )}
        />
      </button>
    </div>
  );
}

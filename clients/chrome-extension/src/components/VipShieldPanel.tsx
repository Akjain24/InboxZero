import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  buildExclusionQuery,
  normalizeRulePattern,
  type ShieldGuards,
  type ShieldStorageSource,
  type VipShieldConfig,
  type WhitelistRule,
  type WhitelistRuleType,
} from "@/lib/vipShield";
import { cn } from "@/lib/utils";

const RULE_TYPE_OPTIONS: Array<{
  value: WhitelistRuleType;
  label: string;
  placeholder: string;
}> = [
  { value: "sender", label: "Sender", placeholder: "receipts@company.com" },
  { value: "domain", label: "Domain", placeholder: "hdfcbank.net" },
  { value: "keyword", label: "Keyword", placeholder: "Flight or Invoice" },
];

const RULE_KIND_LABEL: Record<WhitelistRuleType, string> = {
  sender: "Sender",
  domain: "Domain",
  keyword: "Keyword",
};

interface VipShieldPanelProps {
  config: VipShieldConfig;
  storageSource: ShieldStorageSource;
  onChange: (next: VipShieldConfig) => void;
  onReset: () => void;
}

export function VipShieldPanel({
  config,
  storageSource,
  onChange,
  onReset,
}: VipShieldPanelProps) {
  const [ruleType, setRuleType] = useState<WhitelistRuleType>("sender");
  const [patternInput, setPatternInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const exclusionQuery = buildExclusionQuery(config);
  const activeRuleCount = config.rules.filter((rule) => rule.active).length;
  const activePlaceholder =
    RULE_TYPE_OPTIONS.find((opt) => opt.value === ruleType)?.placeholder ?? "";

  function toggleGuard(key: keyof ShieldGuards) {
    onChange({
      ...config,
      guards: {
        ...config.guards,
        [key]: !config.guards[key],
      },
    });
  }

  function handleAddRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = normalizeRulePattern(ruleType, patternInput);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    const duplicate = config.rules.some(
      (rule) =>
        rule.type === ruleType &&
        rule.pattern.toLowerCase() === parsed.pattern.toLowerCase()
    );
    if (duplicate) {
      setFormError(`Rule already exists for ${parsed.pattern}.`);
      return;
    }

    const nextRule: WhitelistRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: ruleType,
      pattern: parsed.pattern,
      active: true,
    };

    onChange({
      ...config,
      rules: [nextRule, ...config.rules],
    });
    setPatternInput("");
    setFormError(null);
  }

  function handleToggleRule(id: string) {
    onChange({
      ...config,
      rules: config.rules.map((rule) =>
        rule.id === id ? { ...rule, active: !rule.active } : rule
      ),
    });
  }

  function handleRemoveRule(id: string) {
    onChange({
      ...config,
      rules: config.rules.filter((rule) => rule.id !== id),
    });
  }

  async function handleCopyQuery() {
    if (!exclusionQuery || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(exclusionQuery);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col">
      {/* Built-in Gmail Guards */}
      <section className="space-y-2 border-b border-border bg-secondary/40 px-4 py-3">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Built-in guards
          </p>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            Applied to every run
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs transition-colors hover:bg-secondary/40">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={config.guards.protectStarred}
                onChange={() => toggleGuard("protectStarred")}
                className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
              />
              <span className="font-medium text-foreground">Skip starred mail</span>
            </div>
            <code className="font-mono text-[10px] text-muted-foreground">-is:starred</code>
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs transition-colors hover:bg-secondary/40">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={config.guards.protectPrimary}
                onChange={() => toggleGuard("protectPrimary")}
                className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
              />
              <span className="font-medium text-foreground">Skip Primary tab</span>
            </div>
            <code className="font-mono text-[10px] text-muted-foreground">-category:primary</code>
          </label>
        </div>
      </section>

      {/* Add Rule Form */}
      <section className="space-y-2 border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Add VIP rule
          </p>
          <div className="flex items-center gap-1" role="group" aria-label="Rule type">
            {RULE_TYPE_OPTIONS.map((option) => {
              const active = ruleType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setRuleType(option.value);
                    setFormError(null);
                  }}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#115E59]"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleAddRule} className="flex items-center gap-2">
          <input
            type="text"
            value={patternInput}
            onChange={(e) => {
              setPatternInput(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={activePlaceholder}
            aria-label={`VIP ${RULE_KIND_LABEL[ruleType].toLowerCase()} pattern`}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" size="sm" className="shrink-0">
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </form>

        <AnimatePresence>
          {formError && (
            <motion.p
              initial={{ opacity: 0, y: -2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.12 }}
              role="alert"
              className="flex items-center gap-1.5 rounded-md border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-2.5 py-1.5 text-[11px] text-[#991B1B]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{formError}</span>
            </motion.p>
          )}
        </AnimatePresence>
      </section>

      {/* Saved Rules List */}
      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">
            Protected rules{" "}
            <span className="font-mono tabular-nums text-muted-foreground">
              ({activeRuleCount}/{config.rules.length})
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              onReset();
            }}
            className="inline-flex items-center gap-1 rounded font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>

        {config.rules.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <Shield className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">No custom VIP rules</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Add a sender, domain, or subject keyword above.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={onReset}
            >
              Restore defaults
            </Button>
          </div>
        ) : (
          <ul
            className="max-h-[196px] divide-y divide-border overflow-y-auto"
            aria-label="VIP protection rules"
          >
            {config.rules.map((rule) => (
              <li
                key={rule.id}
                className={cn(
                  "flex items-center justify-between gap-2 px-4 py-2 transition-colors",
                  rule.active ? "bg-card" : "bg-secondary/30 opacity-75"
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Badge
                    variant={rule.active ? "accent" : "neutral"}
                    className="shrink-0 px-1.5 py-0 text-[10px]"
                  >
                    {RULE_KIND_LABEL[rule.type]}
                  </Badge>
                  <span
                    className="truncate font-mono text-xs text-foreground"
                    title={rule.pattern}
                  >
                    {rule.type === "domain"
                      ? `@${rule.pattern}`
                      : rule.type === "keyword"
                        ? `"${rule.pattern}"`
                        : rule.pattern}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleToggleRule(rule.id)}
                    title={rule.active ? "Pause rule" : "Resume rule"}
                    aria-label={
                      rule.active
                        ? `Pause ${rule.pattern} rule`
                        : `Resume ${rule.pattern} rule`
                    }
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {rule.active ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRule(rule.id)}
                    title="Remove rule"
                    aria-label={`Remove ${rule.pattern} rule`}
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-[#B91C1C]/10 hover:text-[#991B1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Query Exclusions & Storage Footer */}
      <footer className="space-y-2 border-t border-border bg-card px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            Active exclusion operators
          </span>
          <button
            type="button"
            onClick={handleCopyQuery}
            disabled={!exclusionQuery}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#115E59] hover:bg-[#0F766E]/10 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>

        <div
          className={cn(
            "rounded-md border px-2.5 py-2 font-mono text-[11px] leading-relaxed",
            exclusionQuery
              ? "border-border bg-secondary/40 text-foreground"
              : "border-[#B45309]/30 bg-[#B45309]/10 text-[#92400E]"
          )}
        >
          <code className="break-all">
            {exclusionQuery || "No exclusions active. Bulk cleanup will match all unread mail."}
          </code>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
          <span>
            {storageSource === "chrome"
              ? "Saved in Chrome extension storage. Applied to every query."
              : "Saved in browser preview storage. Applied to every query."}
          </span>
        </div>
      </footer>
    </div>
  );
}

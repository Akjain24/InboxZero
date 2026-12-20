import { Inbox, Paperclip, Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ATTACHMENT_ACTION_CONFIG,
  formatCount,
  formatSizeMb,
  type AttachmentAction,
  type AttachmentItem,
  type AttachmentThreshold,
  type TrashSpamBucket,
  type TrashSpamCluster,
} from "@/lib/batchPlan";
import { cn } from "@/lib/utils";

const BUCKET_OPTIONS: Array<{ value: TrashSpamBucket; label: string }> = [
  { value: "all", label: "Trash & Spam" },
  { value: "trash", label: "Trash only" },
  { value: "spam", label: "Spam only" },
];

const THRESHOLD_OPTIONS: Array<{ value: AttachmentThreshold; label: string }> = [
  { value: "5M", label: "> 5 MB" },
  { value: "10M", label: "> 10 MB" },
  { value: "25M", label: "> 25 MB" },
];

const ATTACHMENT_ACTIONS: AttachmentAction[] = ["ARCHIVE", "TRASH"];

interface TrashSpamPanelProps {
  bucket: TrashSpamBucket;
  onBucketChange: (bucket: TrashSpamBucket) => void;
  visibleClusters: TrashSpamCluster[];
  totalRemainingCount: number;
  selectedIds: Set<string>;
  disabled: boolean;
  onToggleId: (id: string) => void;
  onToggleSelectAll: () => void;
  onResetSample: () => void;
}

export function TrashSpamPanel({
  bucket,
  onBucketChange,
  visibleClusters,
  totalRemainingCount,
  selectedIds,
  disabled,
  onToggleId,
  onToggleSelectAll,
  onResetSample,
}: TrashSpamPanelProps) {
  const allVisibleSelected =
    visibleClusters.length > 0 && visibleClusters.every((c) => selectedIds.has(c.id));

  return (
    <>
      <section className="border-b border-border px-4 py-2.5">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Folder scope">
          {BUCKET_OPTIONS.map((opt) => {
            const active = bucket === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => onBucketChange(opt.value)}
                className={cn(
                  "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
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
      </section>

      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={onToggleSelectAll}
            disabled={visibleClusters.length === 0 || disabled}
            className="rounded font-medium text-foreground hover:underline disabled:no-underline disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {allVisibleSelected ? "Clear visible" : `Select visible (${visibleClusters.length})`}
          </button>
          <span className="font-mono text-[10px]">Permanent delete</span>
        </div>

        {visibleClusters.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <Inbox className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">
              {totalRemainingCount === 0 ? "Trash & Spam empty" : "No items in this folder"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {totalRemainingCount === 0
                ? "Sample Trash and Spam folders are cleared."
                : "Switch back to Trash & Spam to inspect remaining folders."}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={
                totalRemainingCount === 0 ? onResetSample : () => onBucketChange("all")
              }
            >
              {totalRemainingCount === 0 ? "Restore sample" : "Show all"}
            </Button>
          </div>
        ) : (
          <ul className="max-h-[244px] divide-y divide-border overflow-y-auto" aria-label="Trash and spam folders">
            {visibleClusters.map((cluster) => {
              const isSelected = selectedIds.has(cluster.id);
              return (
                <li
                  key={cluster.id}
                  onClick={() => !disabled && onToggleId(cluster.id)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2.5 px-4 py-2.5 transition-colors hover:bg-secondary/50",
                    isSelected && "bg-[#B91C1C]/[0.04]"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={disabled}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => onToggleId(cluster.id)}
                      aria-label={`Select ${cluster.label}`}
                      className="h-4 w-4 shrink-0 rounded border-border accent-[#B91C1C]"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium text-foreground">
                          {cluster.label}
                        </p>
                        <Badge
                          variant={cluster.bucket === "spam" ? "warning" : "neutral"}
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {cluster.bucket === "spam" ? "Spam" : "Trash"}
                        </Badge>
                      </div>
                      <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        Oldest {cluster.oldestDaysAgo}d
                      </p>
                    </div>
                  </div>

                  <div className="w-20 shrink-0 text-right">
                    <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                      {formatCount(cluster.messageCount)}
                    </p>
                    <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      {formatSizeMb(cluster.totalSizeMb)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

interface AttachmentsPanelProps {
  threshold: AttachmentThreshold;
  onThresholdChange: (threshold: AttachmentThreshold) => void;
  protectStarred: boolean;
  onProtectStarredChange: (value: boolean) => void;
  action: AttachmentAction;
  onActionChange: (action: AttachmentAction) => void;
  visibleItems: AttachmentItem[];
  totalRemainingCount: number;
  selectedIds: Set<string>;
  keptCount: number;
  disabled: boolean;
  onToggleId: (id: string) => void;
  onToggleKeep: (id: string) => void;
  onToggleSelectAll: () => void;
  onResetSample: () => void;
}

export function AttachmentsPanel({
  threshold,
  onThresholdChange,
  protectStarred,
  onProtectStarredChange,
  action,
  onActionChange,
  visibleItems,
  totalRemainingCount,
  selectedIds,
  keptCount,
  disabled,
  onToggleId,
  onToggleKeep,
  onToggleSelectAll,
  onResetSample,
}: AttachmentsPanelProps) {
  const selectableVisible = visibleItems.filter((item) => !item.protectedKeep);
  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((i) => selectedIds.has(i.id));

  return (
    <>
      <section className="space-y-2 border-b border-border px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Minimum attachment size">
            {THRESHOLD_OPTIONS.map((opt) => {
              const active = threshold === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onThresholdChange(opt.value)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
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

          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={protectStarred}
              disabled={disabled}
              onChange={(e) => onProtectStarredChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border accent-[#0F766E]"
            />
            <span>Skip starred</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">Action</span>
          <div className="flex items-center gap-1" role="group" aria-label="Attachment cleanup action">
            {ATTACHMENT_ACTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                onClick={() => onActionChange(opt)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                  action === opt
                    ? "border-foreground/30 bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {ATTACHMENT_ACTION_CONFIG[opt].label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-secondary/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={onToggleSelectAll}
            disabled={selectableVisible.length === 0 || disabled}
            className="rounded font-medium text-foreground hover:underline disabled:no-underline disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {allVisibleSelected ? "Clear visible" : `Select visible (${selectableVisible.length})`}
          </button>
          <span className="font-mono tabular-nums">{formatCount(keptCount)} kept</span>
        </div>

        {visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary">
              <Inbox className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2.5 text-xs font-semibold text-foreground">
              {totalRemainingCount === 0
                ? "Heavy attachments cleared"
                : "No attachments match filters"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {totalRemainingCount === 0
                ? "Sample heavy emails have been cleaned."
                : "Lower the size threshold to 5 MB or include starred items."}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={
                totalRemainingCount === 0
                  ? onResetSample
                  : () => {
                      onThresholdChange("5M");
                      onProtectStarredChange(false);
                    }
              }
            >
              {totalRemainingCount === 0 ? "Restore sample" : "Reset filters"}
            </Button>
          </div>
        ) : (
          <ul
            className="max-h-[224px] divide-y divide-border overflow-y-auto"
            aria-label="Heavy attachment emails"
          >
            {visibleItems.map((item) => {
              const isSelected = selectedIds.has(item.id) && !item.protectedKeep;
              return (
                <li
                  key={item.id}
                  onClick={() => !item.protectedKeep && !disabled && onToggleId(item.id)}
                  className={cn(
                    "flex items-center justify-between gap-2.5 px-4 py-2.5 transition-colors",
                    item.protectedKeep
                      ? "bg-secondary/20"
                      : "cursor-pointer hover:bg-secondary/50",
                    isSelected && "bg-[#0F766E]/[0.05]"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={item.protectedKeep || disabled}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => onToggleId(item.id)}
                      aria-label={`Select ${item.subject}`}
                      className="h-4 w-4 shrink-0 rounded border-border accent-[#0F766E] disabled:opacity-40"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium text-foreground">
                          {item.senderName}
                        </p>
                        {item.protectedKeep && (
                          <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                            Keep
                          </Badge>
                        )}
                      </div>
                      <p className="flex items-center gap-1 truncate font-mono text-[10px] text-muted-foreground">
                        <Paperclip className="h-2.5 w-2.5 shrink-0" />
                        <span className="truncate">{item.filename}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleKeep(item.id);
                      }}
                      disabled={disabled}
                      title={item.protectedKeep ? "Allow cleanup" : "Keep protected"}
                      aria-label={
                        item.protectedKeep
                          ? `Allow cleanup for ${item.filename}`
                          : `Protect ${item.filename}`
                      }
                      className={cn(
                        "rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        item.protectedKeep
                          ? "bg-[#0F766E]/10 text-[#0F766E]"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      <Shield className="h-3.5 w-3.5" />
                    </button>
                    <div className="w-16 text-right">
                      <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {item.sizeMb.toFixed(1)} MB
                      </p>
                      <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {item.ageDays}d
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
  );
}

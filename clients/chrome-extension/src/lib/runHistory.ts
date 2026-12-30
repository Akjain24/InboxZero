export type RunMode = "preview" | "live";
export type RunStatus = "completed" | "failed";

export interface RunHistoryEntry {
  id: string;
  timestampIso: string;
  mode: RunMode;
  query: string;
  matchedCount: number;
  processedCount: number;
  elapsedSec: string;
  status: RunStatus;
  error?: string;
}

export interface RunHistorySummary {
  totalRuns: number;
  totalProcessed: number;
  liveRuns: number;
  previewRuns: number;
}

export const STORAGE_KEY = "inboxzero_run_history_v1";
export const MAX_RUN_HISTORY = 20;

function hasChromeLocalStorage(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.storage !== "undefined" &&
    typeof chrome.storage.local !== "undefined"
  );
}

function isValidEntry(value: unknown): value is RunHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.timestampIso === "string" &&
    (record.mode === "preview" || record.mode === "live") &&
    typeof record.query === "string" &&
    typeof record.matchedCount === "number" &&
    typeof record.processedCount === "number" &&
    typeof record.elapsedSec === "string" &&
    (record.status === "completed" || record.status === "failed")
  );
}

export function sanitizeRunHistory(raw: unknown): RunHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidEntry).slice(0, MAX_RUN_HISTORY);
}

export function appendRunHistory(
  entries: RunHistoryEntry[],
  nextEntry: RunHistoryEntry
): RunHistoryEntry[] {
  return [nextEntry, ...entries].slice(0, MAX_RUN_HISTORY);
}

export function summarizeRunHistory(entries: RunHistoryEntry[]): RunHistorySummary {
  let totalProcessed = 0;
  let liveRuns = 0;
  let previewRuns = 0;

  for (const entry of entries) {
    if (entry.status === "completed") {
      totalProcessed += Math.max(0, entry.processedCount);
    }
    if (entry.mode === "live") {
      liveRuns += 1;
    } else {
      previewRuns += 1;
    }
  }

  return {
    totalRuns: entries.length,
    totalProcessed,
    liveRuns,
    previewRuns,
  };
}

export function formatRelativeTime(timestampIso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(timestampIso);
  if (Number.isNaN(parsed)) return "Unknown time";

  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(parsed));
}

export async function loadRunHistory(): Promise<RunHistoryEntry[]> {
  if (hasChromeLocalStorage()) {
    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        if (chrome.runtime?.lastError) {
          resolve([]);
          return;
        }
        resolve(sanitizeRunHistory(result[STORAGE_KEY]));
      });
    });
  }

  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      return sanitizeRunHistory(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  return [];
}

export async function saveRunHistory(entries: RunHistoryEntry[]): Promise<void> {
  const bounded = sanitizeRunHistory(entries);

  if (hasChromeLocalStorage()) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: bounded }, () => {
        resolve();
      });
    });
  }

  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Ignore quota errors in browser preview mode.
    }
  }
}

export async function clearRunHistory(): Promise<void> {
  if (hasChromeLocalStorage()) {
    return new Promise((resolve) => {
      chrome.storage.local.remove([STORAGE_KEY], () => {
        resolve();
      });
    });
  }

  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors in restricted frames.
    }
  }
}

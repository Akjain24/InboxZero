import { describe, expect, it } from "vitest";
import {
  appendRunHistory,
  formatRelativeTime,
  MAX_RUN_HISTORY,
  sanitizeRunHistory,
  summarizeRunHistory,
  type RunHistoryEntry,
} from "@/lib/runHistory";

function makeEntry(overrides: Partial<RunHistoryEntry> = {}): RunHistoryEntry {
  return {
    id: "run-1",
    timestampIso: "2026-12-30T10:00:00.000Z",
    mode: "preview",
    query: "is:unread -is:starred",
    matchedCount: 1200,
    processedCount: 1200,
    elapsedSec: "0.4",
    status: "completed",
    ...overrides,
  };
}

describe("runHistory", () => {
  it("prepends new runs and caps history at MAX_RUN_HISTORY", () => {
    let entries: RunHistoryEntry[] = [];
    for (let i = 1; i <= MAX_RUN_HISTORY + 5; i++) {
      entries = appendRunHistory(entries, makeEntry({ id: `run-${i}`, processedCount: i }));
    }

    expect(entries).toHaveLength(MAX_RUN_HISTORY);
    expect(entries[0].id).toBe(`run-${MAX_RUN_HISTORY + 5}`);
    expect(entries[MAX_RUN_HISTORY - 1].id).toBe("run-6");
  });

  it("summarizes completed processed counts and live vs preview runs", () => {
    const entries: RunHistoryEntry[] = [
      makeEntry({ id: "1", mode: "live", processedCount: 1500, status: "completed" }),
      makeEntry({ id: "2", mode: "live", processedCount: 999, status: "failed", error: "429" }),
      makeEntry({ id: "3", mode: "preview", processedCount: 6750, status: "completed" }),
    ];

    expect(summarizeRunHistory(entries)).toEqual({
      totalRuns: 3,
      totalProcessed: 8250,
      liveRuns: 2,
      previewRuns: 1,
    });
  });

  it("drops malformed entries when sanitizing stored data", () => {
    const sanitized = sanitizeRunHistory([
      makeEntry({ id: "valid" }),
      { id: 123, mode: "preview" },
      null,
      "bad",
    ]);

    expect(sanitized).toHaveLength(1);
    expect(sanitized[0].id).toBe("valid");
  });

  it("formats relative timestamps cleanly", () => {
    const now = Date.parse("2026-12-30T10:00:00.000Z");
    expect(formatRelativeTime("2026-12-30T09:59:35.000Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-12-30T09:42:00.000Z", now)).toBe("18m ago");
    expect(formatRelativeTime("2026-12-30T07:00:00.000Z", now)).toBe("3h ago");
    expect(formatRelativeTime("not-a-date", now)).toBe("Unknown time");
  });
});

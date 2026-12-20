import { afterEach, describe, expect, it, vi } from "vitest";
import {
  executeBatchDelete,
  executeBatchMarkRead,
  executeBatchModify,
  fetchAllMatchingIds,
  fetchDryRunEstimate,
} from "@/lib/gmailApi";

describe("gmailApi", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("paginates messages.list and batches batchModify in 1,000-ID chunks", async () => {
    const page1Ids = Array.from({ length: 600 }, (_, i) => ({ id: `m1-${i}` }));
    const page2Ids = Array.from({ length: 450 }, (_, i) => ({ id: `m2-${i}` }));
    const batchBodies: Array<{ ids: string[]; removeLabelIds: string[] }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/messages?")) {
        if (url.includes("pageToken=next-2")) {
          return new Response(JSON.stringify({ messages: page2Ids }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ messages: page1Ids, nextPageToken: "next-2" }),
          { status: 200 }
        );
      }

      if (url.endsWith("/messages/batchModify")) {
        batchBodies.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }

      return new Response("Not found", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const progressUpdates: number[] = [];
    const result = await executeBatchMarkRead("test-token", "is:unread", (processed) => {
      progressUpdates.push(processed);
    });

    expect(result.matchedCount).toBe(1050);
    expect(result.processedCount).toBe(1050);
    expect(batchBodies).toHaveLength(2);
    expect(batchBodies[0].ids).toHaveLength(1000);
    expect(batchBodies[1].ids).toHaveLength(50);
    expect(batchBodies[0].removeLabelIds).toEqual(["UNREAD"]);
    expect(progressUpdates).toEqual([1000, 1050]);
  });

  it("throws a clear error on non-2xx API responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Rate limit exceeded", { status: 429 }))
    );

    await expect(fetchAllMatchingIds("test-token", "is:unread")).rejects.toThrow(
      "Gmail API error (429)"
    );
  });

  it("estimates storage using minimal format without fetching bodies", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/messages?")) {
        return new Response(
          JSON.stringify({ messages: [{ id: "a" }, { id: "b" }, { id: "c" }] }),
          { status: 200 }
        );
      }
      if (url.includes("format=minimal")) {
        return new Response(JSON.stringify({ sizeEstimate: 2 * 1024 * 1024 }), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const estimate = await fetchDryRunEstimate("test-token", "larger:5M", 2);
    expect(estimate.matchedCount).toBe(3);
    expect(estimate.extrapolated).toBe(true);
    expect(estimate.estimatedMb).toBe(6);
  });

  it("supports batchModify for trash/archive and batchDelete for permanent purge", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/messages?")) {
        return new Response(JSON.stringify({ messages: [{ id: "x1" }, { id: "x2" }] }), {
          status: 200,
        });
      }
      if (url.endsWith("/messages/batchModify") || url.endsWith("/messages/batchDelete")) {
        calls.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response(null, { status: 204 });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await executeBatchModify("test-token", "larger:5M", {
      addLabelIds: ["TRASH"],
      removeLabelIds: ["INBOX"],
    });
    await executeBatchDelete("test-token", "in:trash");

    expect(calls[0].url).toContain("/messages/batchModify");
    expect(calls[0].body).toEqual({
      ids: ["x1", "x2"],
      addLabelIds: ["TRASH"],
      removeLabelIds: ["INBOX"],
    });
    expect(calls[1].url).toContain("/messages/batchDelete");
    expect(calls[1].body).toEqual({ ids: ["x1", "x2"] });
  });
});

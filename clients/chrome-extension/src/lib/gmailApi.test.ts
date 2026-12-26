import { afterEach, describe, expect, it, vi } from "vitest";
import {
  executeBatchMarkRead,
  fetchAllMatchingIds,
  fetchDryRunPreview,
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

  it("fetches header-only metadata previews for dry-run queries", async () => {
    const fetchedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes("/messages?")) {
        return new Response(
          JSON.stringify({
            messages: [{ id: "m-1" }, { id: "m-2" }, { id: "m-3" }],
          }),
          { status: 200 }
        );
      }

      if (url.includes("/messages/m-1?")) {
        return new Response(
          JSON.stringify({
            id: "m-1",
            snippet: "Build succeeded",
            payload: {
              headers: [
                { name: "From", value: "GitHub <notifications@github.com>" },
                { name: "Subject", value: "CI passed" },
                { name: "Date", value: "Thu, 24 Dec 2026 10:00:00 +0000" },
              ],
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/messages/m-2?")) {
        return new Response(JSON.stringify({ id: "m-2", payload: { headers: [] } }), {
          status: 200,
        });
      }

      return new Response("Not found", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchDryRunPreview("test-token", "is:unread", 2);
    expect(result.matchedCount).toBe(3);
    expect(result.samples).toHaveLength(2);
    expect(result.samples[0]).toEqual({
      id: "m-1",
      from: "GitHub <notifications@github.com>",
      subject: "CI passed",
      date: "Thu, 24 Dec 2026 10:00:00 +0000",
      snippet: "Build succeeded",
    });
    expect(result.samples[1]).toEqual({
      id: "m-2",
      from: "(unknown)",
      subject: "(no subject)",
      date: "",
      snippet: "",
    });
    expect(
      fetchedUrls.some((url) => url.includes("format=metadata") && url.includes("metadataHeaders=From"))
    ).toBe(true);
    expect(fetchedUrls.some((url) => url.includes("/messages/m-3"))).toBe(false);
  });

  it("returns empty samples without metadata fetches when 0 messages match", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchDryRunPreview("test-token", "larger:99M");
    expect(result.matchedCount).toBe(0);
    expect(result.samples).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

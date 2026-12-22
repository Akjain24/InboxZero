import { afterEach, describe, expect, it, vi } from "vitest";
import {
  executeBatchMarkRead,
  executeBatchModify,
  fetchAllMatchingIds,
  scanTopSenders,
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

  it("applies custom addLabelIds and removeLabelIds in executeBatchModify", async () => {
    const batchBodies: Array<{
      ids: string[];
      addLabelIds?: string[];
      removeLabelIds?: string[];
    }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/messages?")) {
          return new Response(
            JSON.stringify({ messages: [{ id: "m-1" }, { id: "m-2" }] }),
            { status: 200 }
          );
        }
        if (url.endsWith("/messages/batchModify")) {
          batchBodies.push(JSON.parse(String(init?.body)));
          return new Response(null, { status: 204 });
        }
        return new Response("Not found", { status: 404 });
      })
    );

    const res = await executeBatchModify(
      "test-token",
      "from:store-news@amazon.in",
      ["TRASH"],
      ["INBOX"]
    );

    expect(res.processedCount).toBe(2);
    expect(batchBodies).toEqual([
      {
        ids: ["m-1", "m-2"],
        addLabelIds: ["TRASH"],
        removeLabelIds: ["INBOX"],
      },
    ]);
  });

  it("scans header-only metadata and ranks top senders", async () => {
    const requestedUrls: string[] = [];
    const metadataById: Record<string, { from: string; sizeEstimate: number }> = {
      m1: { from: '"Amazon Deals" <store-news@amazon.in>', sizeEstimate: 1024 * 512 },
      m2: { from: '"Amazon Deals" <store-news@amazon.in>', sizeEstimate: 1024 * 512 },
      m3: { from: "notifications@github.com", sizeEstimate: 1024 * 256 },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes("/messages?")) {
          return new Response(
            JSON.stringify({
              messages: [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
              resultSizeEstimate: 3,
            }),
            { status: 200 }
          );
        }
        const id = Object.keys(metadataById).find((k) => url.includes(`/messages/${k}?`));
        if (id) {
          const item = metadataById[id];
          return new Response(
            JSON.stringify({
              id,
              sizeEstimate: item.sizeEstimate,
              payload: { headers: [{ name: "From", value: item.from }] },
            }),
            { status: 200 }
          );
        }
        return new Response("Not found", { status: 404 });
      })
    );

    const scan = await scanTopSenders("test-token", "is:unread", 10, 5);
    expect(scan.scannedCount).toBe(3);
    expect(scan.senders.map((s) => [s.email, s.totalCount])).toEqual([
      ["store-news@amazon.in", 2],
      ["notifications@github.com", 1],
    ]);
    expect(scan.senders[0].totalSizeMb).toBe(1.0);
    expect(
      requestedUrls
        .filter((u) => u.includes("format=metadata"))
        .every((u) => u.includes("metadataHeaders=From"))
    ).toBe(true);
  });
});

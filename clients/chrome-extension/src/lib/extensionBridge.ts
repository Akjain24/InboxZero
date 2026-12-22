import type { MarkReadRunResult, TopSendersScanResult } from "@/lib/gmailApi";

export type ExtensionRequest =
  | { type: "PING" }
  | { type: "EXECUTE_MARK_READ"; query: string }
  | {
      type: "EXECUTE_BATCH_MODIFY";
      query: string;
      addLabelIds: string[];
      removeLabelIds: string[];
    }
  | {
      type: "SCAN_TOP_SENDERS";
      query: string;
      scanLimit?: number;
      topN?: number;
    };

export type ExtensionResponse =
  | { ok: true; connected: boolean }
  | { ok: true; result: MarkReadRunResult }
  | { ok: true; scanResult: TopSendersScanResult }
  | { ok: false; error: string };

export function isExtensionRuntime(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.sendMessage === "function"
  );
}

async function sendExtensionMessage(
  request: ExtensionRequest
): Promise<ExtensionResponse> {
  if (!isExtensionRuntime()) {
    throw new Error(
      "Chrome extension runtime is unavailable in standalone browser preview."
    );
  }

  const response = (await chrome.runtime.sendMessage(request)) as
    | ExtensionResponse
    | undefined;

  if (!response) {
    throw new Error("No response from background service worker.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response;
}

export async function runLiveMarkRead(query: string): Promise<MarkReadRunResult> {
  const response = await sendExtensionMessage({
    type: "EXECUTE_MARK_READ",
    query,
  });
  if (!("result" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }
  return response.result;
}

export async function runLiveBatchModify(
  query: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<MarkReadRunResult> {
  const response = await sendExtensionMessage({
    type: "EXECUTE_BATCH_MODIFY",
    query,
    addLabelIds,
    removeLabelIds,
  });
  if (!("result" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }
  return response.result;
}

export async function runLiveTopSendersScan(
  query: string,
  scanLimit = 200,
  topN = 10
): Promise<TopSendersScanResult> {
  const response = await sendExtensionMessage({
    type: "SCAN_TOP_SENDERS",
    query,
    scanLimit,
    topN,
  });
  if (!("scanResult" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }
  return response.scanResult;
}

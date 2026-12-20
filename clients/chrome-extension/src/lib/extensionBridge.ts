import type { BatchRunResult, DryRunEstimate } from "@/lib/gmailApi";

export type ExtensionRequest =
  | { type: "PING" }
  | { type: "DRY_RUN_PREVIEW"; query: string }
  | { type: "EXECUTE_MARK_READ"; query: string }
  | {
      type: "EXECUTE_BATCH_MODIFY";
      query: string;
      addLabelIds?: string[];
      removeLabelIds?: string[];
    }
  | { type: "EXECUTE_BATCH_DELETE"; query: string };

export type ExtensionResponse =
  | { ok: true; connected: boolean }
  | { ok: true; estimate: DryRunEstimate }
  | { ok: true; result: BatchRunResult }
  | { ok: false; error: string };

export function isExtensionRuntime(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.sendMessage === "function"
  );
}

async function sendExtensionMessage<T extends ExtensionResponse>(
  request: ExtensionRequest
): Promise<T> {
  if (!isExtensionRuntime()) {
    throw new Error("Chrome extension runtime is unavailable in standalone browser preview.");
  }

  const response = (await chrome.runtime.sendMessage(request)) as T | { ok: false; error: string } | undefined;
  if (!response) {
    throw new Error("No response from background service worker.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response;
}

export async function runLiveDryRun(query: string): Promise<DryRunEstimate> {
  const response = await sendExtensionMessage<{ ok: true; estimate: DryRunEstimate }>({
    type: "DRY_RUN_PREVIEW",
    query,
  });
  if (!("estimate" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }
  return response.estimate;
}

export async function runLiveMarkRead(query: string): Promise<BatchRunResult> {
  const response = await sendExtensionMessage<{ ok: true; result: BatchRunResult }>({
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
): Promise<BatchRunResult> {
  const response = await sendExtensionMessage<{ ok: true; result: BatchRunResult }>({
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

export async function runLiveBatchDelete(query: string): Promise<BatchRunResult> {
  const response = await sendExtensionMessage<{ ok: true; result: BatchRunResult }>({
    type: "EXECUTE_BATCH_DELETE",
    query,
  });
  if (!("result" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }
  return response.result;
}

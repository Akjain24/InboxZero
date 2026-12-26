import type { DryRunResult } from "@/lib/dryRunPlan";
import type { MarkReadRunResult } from "@/lib/gmailApi";

export type ExtensionRequest =
  | { type: "PING" }
  | { type: "EXECUTE_MARK_READ"; query: string }
  | { type: "EXECUTE_DRY_RUN"; query: string; sampleLimit?: number };

export type ExtensionResponse =
  | { ok: true; connected: boolean }
  | { ok: true; result: MarkReadRunResult }
  | { ok: true; dryRunResult: DryRunResult }
  | { ok: false; error: string };

export function isExtensionRuntime(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.sendMessage === "function"
  );
}

async function sendExtensionMessage(request: ExtensionRequest): Promise<ExtensionResponse> {
  if (!isExtensionRuntime()) {
    throw new Error("Chrome extension runtime is unavailable in standalone browser preview.");
  }

  const response = (await chrome.runtime.sendMessage(request)) as ExtensionResponse | undefined;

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

export async function runLiveDryRun(
  query: string,
  sampleLimit?: number
): Promise<DryRunResult> {
  const response = await sendExtensionMessage({
    type: "EXECUTE_DRY_RUN",
    query,
    sampleLimit,
  });

  if (!("dryRunResult" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }

  return response.dryRunResult;
}

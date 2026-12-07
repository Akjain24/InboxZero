import type { MarkReadRunResult } from "@/lib/gmailApi";

export type ExtensionRequest =
  | { type: "PING" }
  | { type: "EXECUTE_MARK_READ"; query: string };

export type ExtensionResponse =
  | { ok: true; connected: boolean }
  | { ok: true; result: MarkReadRunResult }
  | { ok: false; error: string };

export function isExtensionRuntime(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.sendMessage === "function"
  );
}

export async function runLiveMarkRead(query: string): Promise<MarkReadRunResult> {
  if (!isExtensionRuntime()) {
    throw new Error("Chrome extension runtime is unavailable in standalone browser preview.");
  }

  const response = (await chrome.runtime.sendMessage({
    type: "EXECUTE_MARK_READ",
    query,
  } satisfies ExtensionRequest)) as ExtensionResponse | undefined;

  if (!response) {
    throw new Error("No response from background service worker.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  if (!("result" in response)) {
    throw new Error("Unexpected response from background service worker.");
  }

  return response.result;
}

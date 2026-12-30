import type { MarkReadRunResult } from "@/lib/gmailApi";

export type ExtensionRequest =
  | { type: "PING" }
  | { type: "CONNECT_OAUTH" }
  | { type: "DISCONNECT_OAUTH" }
  | { type: "EXECUTE_MARK_READ"; query: string };

export type ExtensionResponse =
  | { ok: true; connected: boolean }
  | { ok: true; result: MarkReadRunResult }
  | { ok: false; error: string };

export interface OAuthPingStatus {
  available: boolean;
  connected: boolean;
  error?: string;
}

export function isExtensionRuntime(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime !== "undefined" &&
    typeof chrome.runtime.sendMessage === "function"
  );
}

export async function pingOAuthConnection(): Promise<OAuthPingStatus> {
  if (!isExtensionRuntime()) {
    return { available: false, connected: false };
  }

  try {
    const response = (await chrome.runtime.sendMessage({
      type: "PING",
    } satisfies ExtensionRequest)) as ExtensionResponse | undefined;

    if (!response) {
      return { available: true, connected: false, error: "No response from service worker." };
    }
    if (!response.ok) {
      return { available: true, connected: false, error: response.error };
    }
    if ("connected" in response) {
      return { available: true, connected: response.connected };
    }
    return { available: true, connected: false };
  } catch (err: unknown) {
    return {
      available: true,
      connected: false,
      error: err instanceof Error ? err.message : "Failed to query OAuth status.",
    };
  }
}

export async function connectOAuth(): Promise<boolean> {
  if (!isExtensionRuntime()) {
    throw new Error("Chrome extension runtime is unavailable in standalone browser preview.");
  }

  const response = (await chrome.runtime.sendMessage({
    type: "CONNECT_OAUTH",
  } satisfies ExtensionRequest)) as ExtensionResponse | undefined;

  if (!response) {
    throw new Error("No response from background service worker.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  return "connected" in response ? response.connected : false;
}

export async function disconnectOAuth(): Promise<void> {
  if (!isExtensionRuntime()) {
    throw new Error("Chrome extension runtime is unavailable in standalone browser preview.");
  }

  const response = (await chrome.runtime.sendMessage({
    type: "DISCONNECT_OAUTH",
  } satisfies ExtensionRequest)) as ExtensionResponse | undefined;

  if (!response) {
    throw new Error("No response from background service worker.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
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

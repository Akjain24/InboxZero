import type { ExtensionRequest, ExtensionResponse } from "@/lib/extensionBridge";
import { executeBatchMarkRead } from "@/lib/gmailApi";

async function getOAuthToken(interactive: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!chrome.identity?.getAuthToken) {
      reject(
        new Error(
          "chrome.identity is unavailable. Configure oauth2.client_id in manifest.json before running live cleanup."
        )
      );
      return;
    }

    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message ?? "Google OAuth failed."));
        return;
      }
      if (!token) {
        reject(new Error("No OAuth token returned by Google Identity."));
        return;
      }
      resolve(token);
    });
  });
}

async function removeCachedOAuthToken(): Promise<void> {
  if (!chrome.identity?.getAuthToken) {
    return;
  }

  let token: string;
  try {
    token = await getOAuthToken(false);
  } catch {
    return;
  }

  if (typeof chrome.identity.removeCachedAuthToken === "function") {
    await new Promise<void>((resolve, reject) => {
      chrome.identity.removeCachedAuthToken({ token }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message ?? "Failed to clear cached token."));
          return;
        }
        resolve();
      });
    });
  }
}

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionRequest,
    _sender,
    sendResponse: (response: ExtensionResponse) => void
  ) => {
    if (!message || typeof message.type !== "string") {
      sendResponse({ ok: false, error: "Invalid request payload." });
      return false;
    }

    if (message.type === "PING") {
      getOAuthToken(false)
        .then(() => sendResponse({ ok: true, connected: true }))
        .catch(() => sendResponse({ ok: true, connected: false }));
      return true;
    }

    if (message.type === "CONNECT_OAUTH") {
      getOAuthToken(true)
        .then(() => sendResponse({ ok: true, connected: true }))
        .catch((err: unknown) => {
          const messageText = err instanceof Error ? err.message : "Google OAuth failed.";
          sendResponse({ ok: false, error: messageText });
        });
      return true;
    }

    if (message.type === "DISCONNECT_OAUTH") {
      removeCachedOAuthToken()
        .then(() => sendResponse({ ok: true, connected: false }))
        .catch((err: unknown) => {
          const messageText =
            err instanceof Error ? err.message : "Failed to disconnect OAuth token.";
          sendResponse({ ok: false, error: messageText });
        });
      return true;
    }

    if (message.type === "EXECUTE_MARK_READ") {
      const query = typeof message.query === "string" ? message.query.trim() : "";
      if (!query) {
        sendResponse({ ok: false, error: "Query is required." });
        return false;
      }

      getOAuthToken(true)
        .then((token) => executeBatchMarkRead(token, query))
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err: unknown) => {
          const messageText = err instanceof Error ? err.message : "Cleanup failed.";
          sendResponse({ ok: false, error: messageText });
        });
      return true;
    }

    sendResponse({ ok: false, error: "Unsupported message type." });
    return false;
  }
);

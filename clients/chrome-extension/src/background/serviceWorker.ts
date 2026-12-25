import type { ExtensionRequest, ExtensionResponse } from "@/lib/extensionBridge";
import { executeBatchMarkRead, executeBatchModify } from "@/lib/gmailApi";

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

    if (message.type === "EXECUTE_BATCH_MODIFY") {
      const query = typeof message.query === "string" ? message.query.trim() : "";
      const addLabelIds = Array.isArray(message.addLabelIds)
        ? message.addLabelIds.filter((id): id is string => typeof id === "string")
        : [];
      const removeLabelIds = Array.isArray(message.removeLabelIds)
        ? message.removeLabelIds.filter((id): id is string => typeof id === "string")
        : [];

      if (!query) {
        sendResponse({ ok: false, error: "Query is required." });
        return false;
      }
      if (addLabelIds.length === 0 && removeLabelIds.length === 0) {
        sendResponse({ ok: false, error: "At least one label change is required." });
        return false;
      }

      getOAuthToken(true)
        .then((token) => executeBatchModify(token, query, addLabelIds, removeLabelIds))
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

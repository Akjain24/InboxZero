import type { ExtensionRequest, ExtensionResponse } from "@/lib/extensionBridge";
import {
  executeBatchMarkRead,
  executeBatchModify,
  scanTopSenders,
} from "@/lib/gmailApi";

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

function handleAsync(
  promise: Promise<ExtensionResponse>,
  sendResponse: (response: ExtensionResponse) => void
): boolean {
  promise
    .then(sendResponse)
    .catch((err: unknown) => {
      const messageText = err instanceof Error ? err.message : "Cleanup failed.";
      sendResponse({ ok: false, error: messageText });
    });
  return true;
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
      return handleAsync(
        getOAuthToken(false)
          .then(() => ({ ok: true as const, connected: true }))
          .catch(() => ({ ok: true as const, connected: false })),
        sendResponse
      );
    }

    if (message.type === "EXECUTE_MARK_READ") {
      const query = typeof message.query === "string" ? message.query.trim() : "";
      if (!query) {
        sendResponse({ ok: false, error: "Query is required." });
        return false;
      }
      return handleAsync(
        getOAuthToken(true)
          .then((token) => executeBatchMarkRead(token, query))
          .then((result) => ({ ok: true as const, result })),
        sendResponse
      );
    }

    if (message.type === "EXECUTE_BATCH_MODIFY") {
      const query = typeof message.query === "string" ? message.query.trim() : "";
      const addLabelIds = Array.isArray(message.addLabelIds)
        ? message.addLabelIds
        : [];
      const removeLabelIds = Array.isArray(message.removeLabelIds)
        ? message.removeLabelIds
        : [];
      if (!query) {
        sendResponse({ ok: false, error: "Query is required." });
        return false;
      }
      return handleAsync(
        getOAuthToken(true)
          .then((token) =>
            executeBatchModify(token, query, addLabelIds, removeLabelIds)
          )
          .then((result) => ({ ok: true as const, result })),
        sendResponse
      );
    }

    if (message.type === "SCAN_TOP_SENDERS") {
      const query = typeof message.query === "string" ? message.query.trim() : "";
      if (!query) {
        sendResponse({ ok: false, error: "Query is required." });
        return false;
      }
      return handleAsync(
        getOAuthToken(true)
          .then((token) =>
            scanTopSenders(token, query, message.scanLimit, message.topN)
          )
          .then((scanResult) => ({ ok: true as const, scanResult })),
        sendResponse
      );
    }

    sendResponse({ ok: false, error: "Unsupported message type." });
    return false;
  }
);

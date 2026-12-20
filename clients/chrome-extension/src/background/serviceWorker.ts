import type { ExtensionRequest, ExtensionResponse } from "@/lib/extensionBridge";
import {
  executeBatchDelete,
  executeBatchMarkRead,
  executeBatchModify,
  fetchDryRunEstimate,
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

function runWithAuth<T>(
  work: (token: string) => Promise<T>,
  wrapResult: (value: T) => ExtensionResponse,
  sendResponse: (response: ExtensionResponse) => void
): true {
  getOAuthToken(true)
    .then(work)
    .then((value) => sendResponse(wrapResult(value)))
    .catch((err: unknown) => {
      const messageText = err instanceof Error ? err.message : "Gmail operation failed.";
      sendResponse({ ok: false, error: messageText });
    });
  return true;
}

function requireQuery(raw: unknown, sendResponse: (response: ExtensionResponse) => void): string | null {
  const query = typeof raw === "string" ? raw.trim() : "";
  if (!query) {
    sendResponse({ ok: false, error: "Query is required." });
    return null;
  }
  return query;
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

    if (message.type === "DRY_RUN_PREVIEW") {
      const query = requireQuery(message.query, sendResponse);
      if (!query) return false;
      return runWithAuth(
        (token) => fetchDryRunEstimate(token, query),
        (estimate) => ({ ok: true, estimate }),
        sendResponse
      );
    }

    if (message.type === "EXECUTE_MARK_READ") {
      const query = requireQuery(message.query, sendResponse);
      if (!query) return false;
      return runWithAuth(
        (token) => executeBatchMarkRead(token, query),
        (result) => ({ ok: true, result }),
        sendResponse
      );
    }

    if (message.type === "EXECUTE_BATCH_MODIFY") {
      const query = requireQuery(message.query, sendResponse);
      if (!query) return false;
      const addLabelIds = Array.isArray(message.addLabelIds) ? message.addLabelIds : [];
      const removeLabelIds = Array.isArray(message.removeLabelIds) ? message.removeLabelIds : [];
      return runWithAuth(
        (token) => executeBatchModify(token, query, { addLabelIds, removeLabelIds }),
        (result) => ({ ok: true, result }),
        sendResponse
      );
    }

    if (message.type === "EXECUTE_BATCH_DELETE") {
      const query = requireQuery(message.query, sendResponse);
      if (!query) return false;
      return runWithAuth(
        (token) => executeBatchDelete(token, query),
        (result) => ({ ok: true, result }),
        sendResponse
      );
    }

    sendResponse({ ok: false, error: "Unsupported message type." });
    return false;
  }
);

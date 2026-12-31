import { afterEach, describe, expect, it, vi } from "vitest";
import { GMAIL_MODIFY_SCOPE } from "@/lib/batchPlan";
import {
  buildOAuthManifestSnippet,
  DEFAULT_EXTENSION_SETTINGS,
  inspectManifestOAuth,
  loadExtensionSettings,
  normalizeSettings,
  resetExtensionSettings,
  saveExtensionSettings,
  SETTINGS_STORAGE_KEY,
} from "@/lib/extensionSettings";

describe("normalizeSettings", () => {
  it("returns defaults for empty or invalid input", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_EXTENSION_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_EXTENSION_SETTINGS);
  });

  it("clamps numeric thresholds and rejects unknown age filters", () => {
    expect(
      normalizeSettings({
        defaultAge: "invalid" as unknown as "all",
        dryRunSampleLimit: 100,
        batchPauseMs: -50,
        protectStarredByDefault: false,
      })
    ).toEqual({
      defaultAge: "all",
      protectStarredByDefault: false,
      requireTrashConfirmation: true,
      dryRunSampleLimit: 25,
      batchPauseMs: 0,
    });
  });
});

describe("inspectManifestOAuth", () => {
  it("reports missing oauth2 configuration safely", () => {
    expect(inspectManifestOAuth({})).toEqual({
      hasClientId: false,
      clientIdPreview: null,
      hasModifyScope: false,
      scopes: [],
      readyForLiveMode: false,
    });

    expect(
      inspectManifestOAuth({
        oauth2: {
          client_id: "YOUR_CHROME_EXTENSION_CLIENT_ID.apps.googleusercontent.com",
          scopes: [GMAIL_MODIFY_SCOPE],
        },
      }).readyForLiveMode
    ).toBe(false);
  });

  it("marks manifest ready when client_id and gmail.modify scope are present", () => {
    const status = inspectManifestOAuth({
      oauth2: {
        client_id: "1234567890-abcdeffedcba.apps.googleusercontent.com",
        scopes: [GMAIL_MODIFY_SCOPE],
      },
    });

    expect(status.hasClientId).toBe(true);
    expect(status.hasModifyScope).toBe(true);
    expect(status.readyForLiveMode).toBe(true);
    expect(status.clientIdPreview).toBe("12345678...sercontent.com");
  });

  it("builds a manifest snippet containing gmail.modify scope", () => {
    const snippet = JSON.parse(buildOAuthManifestSnippet()) as {
      oauth2: { client_id: string; scopes: string[] };
    };
    expect(snippet.oauth2.scopes).toEqual([GMAIL_MODIFY_SCOPE]);
  });
});

describe("settings storage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads, saves, and resets via chrome.storage.local when available", async () => {
    const store: Record<string, unknown> = {};
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (payload: Record<string, unknown>) => {
            Object.assign(store, payload);
          }),
        },
      },
    });

    expect(await loadExtensionSettings()).toEqual(DEFAULT_EXTENSION_SETTINGS);

    const saved = await saveExtensionSettings({
      defaultAge: "90d",
      batchPauseMs: 500,
      dryRunSampleLimit: 10,
    });
    expect(saved.defaultAge).toBe("90d");
    expect(saved.batchPauseMs).toBe(500);
    expect(store[SETTINGS_STORAGE_KEY]).toEqual(saved);

    const loaded = await loadExtensionSettings();
    expect(loaded).toEqual(saved);

    const reset = await resetExtensionSettings();
    expect(reset).toEqual(DEFAULT_EXTENSION_SETTINGS);
  });
});

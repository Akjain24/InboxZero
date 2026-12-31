import {
  GMAIL_MODIFY_SCOPE,
  PAUSE_BETWEEN_BATCHES_MS,
  type AgeFilter,
} from "@/lib/batchPlan";

export const SETTINGS_STORAGE_KEY = "inboxzero.extension.settings.v1";

export const MIN_SAMPLE_LIMIT = 1;
export const MAX_SAMPLE_LIMIT = 25;
export const DEFAULT_SAMPLE_LIMIT = 5;

export const MIN_BATCH_PAUSE_MS = 0;
export const MAX_BATCH_PAUSE_MS = 2000;

export interface ExtensionSettings {
  defaultAge: AgeFilter;
  protectStarredByDefault: boolean;
  requireTrashConfirmation: boolean;
  dryRunSampleLimit: number;
  batchPauseMs: number;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  defaultAge: "all",
  protectStarredByDefault: true,
  requireTrashConfirmation: true,
  dryRunSampleLimit: DEFAULT_SAMPLE_LIMIT,
  batchPauseMs: PAUSE_BETWEEN_BATCHES_MS,
};

export interface ManifestLike {
  version?: string;
  permissions?: string[];
  oauth2?: {
    client_id?: string;
    scopes?: string[];
  };
}

export interface OAuthManifestStatus {
  hasClientId: boolean;
  clientIdPreview: string | null;
  hasModifyScope: boolean;
  scopes: string[];
  readyForLiveMode: boolean;
}

const VALID_AGES = new Set<AgeFilter>(["all", "30d", "90d", "365d"]);

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return Math.min(max, Math.max(min, rounded));
}

export function normalizeSettings(
  input: Partial<ExtensionSettings> | null | undefined
): ExtensionSettings {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_EXTENSION_SETTINGS };
  }

  return {
    defaultAge: VALID_AGES.has(input.defaultAge as AgeFilter)
      ? (input.defaultAge as AgeFilter)
      : DEFAULT_EXTENSION_SETTINGS.defaultAge,
    protectStarredByDefault:
      typeof input.protectStarredByDefault === "boolean"
        ? input.protectStarredByDefault
        : DEFAULT_EXTENSION_SETTINGS.protectStarredByDefault,
    requireTrashConfirmation:
      typeof input.requireTrashConfirmation === "boolean"
        ? input.requireTrashConfirmation
        : DEFAULT_EXTENSION_SETTINGS.requireTrashConfirmation,
    dryRunSampleLimit: clampInt(
      input.dryRunSampleLimit,
      MIN_SAMPLE_LIMIT,
      MAX_SAMPLE_LIMIT,
      DEFAULT_EXTENSION_SETTINGS.dryRunSampleLimit
    ),
    batchPauseMs: clampInt(
      input.batchPauseMs,
      MIN_BATCH_PAUSE_MS,
      MAX_BATCH_PAUSE_MS,
      DEFAULT_EXTENSION_SETTINGS.batchPauseMs
    ),
  };
}

function maskClientId(rawClientId: string): string {
  const trimmed = rawClientId.trim();
  if (trimmed.length <= 18) {
    return trimmed;
  }
  return `${trimmed.slice(0, 8)}...${trimmed.slice(-14)}`;
}

export function inspectManifestOAuth(
  manifest: ManifestLike | null | undefined
): OAuthManifestStatus {
  const rawClientId = manifest?.oauth2?.client_id?.trim() ?? "";
  const isPlaceholder =
    rawClientId.length === 0 ||
    rawClientId.startsWith("YOUR_") ||
    rawClientId.includes("REPLACE_ME");
  const hasClientId = !isPlaceholder;

  const scopes = Array.isArray(manifest?.oauth2?.scopes)
    ? manifest.oauth2.scopes.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
  const hasModifyScope = scopes.includes(GMAIL_MODIFY_SCOPE);

  return {
    hasClientId,
    clientIdPreview: hasClientId ? maskClientId(rawClientId) : null,
    hasModifyScope,
    scopes,
    readyForLiveMode: hasClientId && hasModifyScope,
  };
}

export function buildOAuthManifestSnippet(): string {
  return JSON.stringify(
    {
      oauth2: {
        client_id: "YOUR_CHROME_EXTENSION_CLIENT_ID.apps.googleusercontent.com",
        scopes: [GMAIL_MODIFY_SCOPE],
      },
    },
    null,
    2
  );
}

function hasChromeLocalStorage(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.storage !== "undefined" &&
    typeof chrome.storage.local !== "undefined"
  );
}

export async function loadExtensionSettings(): Promise<ExtensionSettings> {
  if (hasChromeLocalStorage()) {
    const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return normalizeSettings(
      stored?.[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined
    );
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) {
        return { ...DEFAULT_EXTENSION_SETTINGS };
      }
      return normalizeSettings(JSON.parse(raw) as Partial<ExtensionSettings>);
    } catch {
      return { ...DEFAULT_EXTENSION_SETTINGS };
    }
  }

  return { ...DEFAULT_EXTENSION_SETTINGS };
}

export async function saveExtensionSettings(
  settings: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const normalized = normalizeSettings(settings);

  if (hasChromeLocalStorage()) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: normalized });
    return normalized;
  }

  if (typeof window !== "undefined" && window.localStorage) {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  }

  return normalized;
}

export async function resetExtensionSettings(): Promise<ExtensionSettings> {
  return saveExtensionSettings(DEFAULT_EXTENSION_SETTINGS);
}

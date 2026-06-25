import { ext } from "./browser";
import type { ExtensionSettings, UndoSnapshot } from "./types";

const SETTINGS_KEY = "settings";
const UNDO_KEY = "lastUndo";

export const defaultSettings: ExtensionSettings = {
  locale: "zh",
  providerPreset: "deepseek",
  apiEndpoint: "https://api.deepseek.com",
  apiKey: "",
  model: "deepseek-v4-flash",
  ignorePinnedTabs: true,
  ignoreGroupedTabs: true,
  titleUrlOnly: false
};

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await ext.storage.local.get(SETTINGS_KEY);
  return { ...defaultSettings, ...(result[SETTINGS_KEY] ?? {}) };
}

export async function saveSettings(
  settings: ExtensionSettings
): Promise<ExtensionSettings> {
  const normalized = { ...defaultSettings, ...settings };
  await ext.storage.local.set({ [SETTINGS_KEY]: normalized });
  return normalized;
}

export async function getLastUndo(): Promise<UndoSnapshot | null> {
  const result = await ext.storage.local.get(UNDO_KEY);
  return (result[UNDO_KEY] as UndoSnapshot | undefined) ?? null;
}

export async function saveLastUndo(snapshot: UndoSnapshot | null): Promise<void> {
  if (!snapshot) {
    await ext.storage.local.remove(UNDO_KEY);
    return;
  }

  await ext.storage.local.set({ [UNDO_KEY]: snapshot });
}

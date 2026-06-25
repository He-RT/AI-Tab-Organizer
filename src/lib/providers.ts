import type { ExtensionSettings, ProviderPreset } from "./types";

export type ProviderConfig = {
  id: ProviderPreset;
  label: string;
  endpoint: string;
  model: string;
};

export const providerConfigs: ProviderConfig[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    endpoint: "https://api.deepseek.com",
    model: "deepseek-v4-flash"
  },
  {
    id: "openai",
    label: "OpenAI",
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4.1-mini"
  },
  {
    id: "custom",
    label: "Custom",
    endpoint: "",
    model: ""
  }
];

export function applyProviderPreset(
  settings: ExtensionSettings,
  preset: ProviderPreset
): ExtensionSettings {
  const config = providerConfigs.find((provider) => provider.id === preset);
  if (!config || preset === "custom") {
    return { ...settings, providerPreset: preset };
  }

  return {
    ...settings,
    providerPreset: preset,
    apiEndpoint: config.endpoint,
    model: config.model
  };
}

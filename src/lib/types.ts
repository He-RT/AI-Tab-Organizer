export type ExtractionStatus = "full" | "fallback" | "blocked" | "error";
export type Locale = "en" | "zh";
export type ProviderPreset = "deepseek" | "openai" | "custom";
export type ScanPhase =
  | "idle"
  | "settings"
  | "tabs"
  | "extracting"
  | "classifying"
  | "validating"
  | "complete"
  | "cancelled"
  | "error";

export type TabGroupColor =
  | "grey"
  | "blue"
  | "red"
  | "yellow"
  | "green"
  | "pink"
  | "purple"
  | "cyan"
  | "orange";

export type TabSemanticSnapshot = {
  tabId: number;
  windowId: number;
  groupId: number;
  pinned: boolean;
  url: string;
  domain: string;
  title: string;
  metaDescription?: string;
  ogTitle?: string;
  ogDescription?: string;
  headings: string[];
  textSample: string;
  language?: string;
  extractionStatus: ExtractionStatus;
  extractedAt: number;
};

export type SuggestedGroup = {
  id: string;
  name: string;
  color: TabGroupColor;
  confidence: number;
  tabIds: number[];
  rationale?: string;
};

export type GroupingPlan = {
  groups: SuggestedGroup[];
  ungroupedTabIds: number[];
  warnings: string[];
};

export type UndoSnapshot = {
  createdGroupIds: number[];
  previousTabGroupByTabId: Record<number, number>;
  appliedAt: number;
};

export type ExtensionSettings = {
  locale: Locale;
  providerPreset: ProviderPreset;
  apiEndpoint: string;
  apiKey: string;
  model: string;
  ignorePinnedTabs: boolean;
  ignoreGroupedTabs: boolean;
  titleUrlOnly: boolean;
};

export type ScanResult = {
  snapshots: TabSemanticSnapshot[];
  plan: GroupingPlan;
};

export type ScanProgress = {
  phase: ScanPhase;
  message?: string;
  totalTabs: number;
  eligibleTabs: number;
  completedTabs: number;
  elapsedMs: number;
};

export type ConnectionTestResult = {
  ok: boolean;
  endpoint: string;
  model: string;
  latencyMs?: number;
  errorType?: "auth" | "model" | "endpoint" | "timeout" | "network" | "unknown";
  message: string;
};

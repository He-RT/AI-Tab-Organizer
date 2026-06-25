import type {
  ConnectionTestResult,
  ExtensionSettings,
  GroupingPlan,
  ScanProgress,
  ScanResult
} from "./types";

export type UiMessage =
  | { type: "settings:get" }
  | { type: "settings:save"; settings: ExtensionSettings }
  | { type: "settings:testConnection"; settings: ExtensionSettings }
  | { type: "grouping:apply"; plan: GroupingPlan }
  | { type: "grouping:undo" };

export type PortRequest =
  | { type: "scan:start" }
  | { type: "scan:cancel" };

export type PortEvent =
  | { type: "scan:progress"; progress: ScanProgress }
  | { type: "scan:result"; result: ScanResult }
  | { type: "scan:error"; error: string }
  | { type: "scan:cancelled" };

export type WorkerResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type ResponseByMessageType = {
  "settings:get": ExtensionSettings;
  "settings:save": ExtensionSettings;
  "settings:testConnection": ConnectionTestResult;
  "grouping:apply": { createdGroupIds: number[] };
  "grouping:undo": { restored: boolean };
};

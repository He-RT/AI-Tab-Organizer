import type { ExtensionSettings, GroupingPlan, ScanResult } from "./types";

export type UiMessage =
  | { type: "settings:get" }
  | { type: "settings:save"; settings: ExtensionSettings }
  | { type: "scan:currentWindow" }
  | { type: "grouping:apply"; plan: GroupingPlan }
  | { type: "grouping:undo" };

export type WorkerResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type ResponseByMessageType = {
  "settings:get": ExtensionSettings;
  "settings:save": ExtensionSettings;
  "scan:currentWindow": ScanResult;
  "grouping:apply": { createdGroupIds: number[] };
  "grouping:undo": { restored: boolean };
};

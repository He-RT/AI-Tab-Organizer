import { ext } from "../lib/browser";
import { classifyTabs } from "../lib/classifier";
import { applyGroupingPlan, undoLastGrouping } from "../lib/grouping";
import type {
  ResponseByMessageType,
  UiMessage,
  WorkerResponse
} from "../lib/messages";
import { extractTabSnapshot } from "../lib/semantic";
import { getSettings, saveSettings } from "../lib/storage";
import type { ScanResult, TabSemanticSnapshot } from "../lib/types";

let latestSnapshots: TabSemanticSnapshot[] = [];

ext.runtime.onInstalled.addListener(() => {
  void ext.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

ext.runtime.onMessage.addListener(
  (
    message: UiMessage,
    _sender,
    sendResponse: (response: WorkerResponse<unknown>) => void
  ) => {
    handleMessage(message)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
      );

    return true;
  }
);

async function handleMessage<T extends UiMessage>(
  message: T
): Promise<ResponseByMessageType[T["type"]]> {
  switch (message.type) {
    case "settings:get":
      return getSettings() as Promise<ResponseByMessageType[T["type"]]>;
    case "settings:save":
      return saveSettings(message.settings) as Promise<
        ResponseByMessageType[T["type"]]
      >;
    case "scan:currentWindow":
      return scanCurrentWindow() as Promise<ResponseByMessageType[T["type"]]>;
    case "grouping:apply": {
      const undo = await applyGroupingPlan(message.plan, latestSnapshots);
      return { createdGroupIds: undo.createdGroupIds } as ResponseByMessageType[T["type"]];
    }
    case "grouping:undo": {
      const restored = await undoLastGrouping();
      return { restored } as ResponseByMessageType[T["type"]];
    }
    default:
      throw new Error("Unsupported message type.");
  }
}

async function scanCurrentWindow(): Promise<ScanResult> {
  const settings = await getSettings();
  const tabs = await ext.tabs.query({ currentWindow: true });
  const eligibleTabs = tabs.filter((tab) => {
    if (!tab.id || !tab.url) return false;
    if (settings.ignorePinnedTabs && tab.pinned) return false;
    if (
      settings.ignoreGroupedTabs &&
      tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE
    ) {
      return false;
    }
    return true;
  });

  const snapshots = await mapWithConcurrency(eligibleTabs, 5, (tab) =>
    extractTabSnapshot(tab, settings)
  );

  latestSnapshots = snapshots;
  const plan = await classifyTabs(snapshots, settings);

  return { snapshots, plan };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );

  return results;
}

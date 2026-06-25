import { ext } from "../lib/browser";
import { classifyTabs, testChatConnection } from "../lib/classifier";
import { applyGroupingPlan, undoLastGrouping } from "../lib/grouping";
import type {
  PortEvent,
  PortRequest,
  ResponseByMessageType,
  UiMessage,
  WorkerResponse
} from "../lib/messages";
import { extractTabSnapshot } from "../lib/semantic";
import { getSettings, saveSettings } from "../lib/storage";
import type {
  ExtensionSettings,
  ScanPhase,
  ScanProgress,
  ScanResult,
  TabSemanticSnapshot
} from "../lib/types";

let latestSnapshots: TabSemanticSnapshot[] = [];
let activeScanJob: ScanJob | null = null;

type ScanJob = {
  port: chrome.runtime.Port;
  abortController: AbortController;
  startedAt: number;
  cancelled: boolean;
};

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

ext.runtime.onConnect.addListener((port) => {
  if (port.name !== "scan") return;

  port.onMessage.addListener((message: PortRequest) => {
    if (message.type === "scan:start") {
      void startScanJob(port);
      return;
    }

    if (message.type === "scan:cancel") {
      cancelActiveScan();
    }
  });

  port.onDisconnect.addListener(() => {
    if (activeScanJob?.port === port) {
      cancelActiveScan();
    }
  });
});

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
    case "settings:testConnection":
      return testChatConnection(message.settings) as Promise<
        ResponseByMessageType[T["type"]]
      >;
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

async function startScanJob(port: chrome.runtime.Port): Promise<void> {
  cancelActiveScan();

  const job: ScanJob = {
    port,
    abortController: new AbortController(),
    startedAt: Date.now(),
    cancelled: false
  };

  activeScanJob = job;

  try {
    const result = await scanCurrentWindow(job);
    if (job.cancelled || job.abortController.signal.aborted) {
      postPortEvent(port, { type: "scan:cancelled" });
      return;
    }

    postProgress(job, "complete", {
      message: "Scan complete.",
      completedTabs: result.snapshots.length,
      eligibleTabs: result.snapshots.length
    });
    postPortEvent(port, { type: "scan:result", result });
  } catch (error) {
    if (job.cancelled || job.abortController.signal.aborted) {
      postPortEvent(port, { type: "scan:cancelled" });
      return;
    }

    postPortEvent(port, {
      type: "scan:error",
      error: error instanceof Error ? error.message : String(error)
    });
  } finally {
    if (activeScanJob === job) activeScanJob = null;
  }
}

function cancelActiveScan() {
  if (!activeScanJob) return;
  activeScanJob.cancelled = true;
  activeScanJob.abortController.abort();
}

async function scanCurrentWindow(job: ScanJob): Promise<ScanResult> {
  postProgress(job, "settings", { message: "Loading settings." });
  const settings = await getSettings();
  throwIfAborted(job);

  postProgress(job, "tabs", { message: "Reading current-window tabs." });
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

  postProgress(job, "extracting", {
    message: "Extracting page semantics.",
    totalTabs: tabs.length,
    eligibleTabs: eligibleTabs.length,
    completedTabs: 0
  });

  let completedTabs = 0;
  const snapshots = await mapWithConcurrency(eligibleTabs, 5, async (tab) => {
    throwIfAborted(job);
    const snapshot = await extractTabSnapshot(tab, settings);
    completedTabs += 1;
    postProgress(job, "extracting", {
      message: "Extracting page semantics.",
      totalTabs: tabs.length,
      eligibleTabs: eligibleTabs.length,
      completedTabs
    });
    return snapshot;
  });

  throwIfAborted(job);

  postProgress(job, "classifying", {
    message: "Calling classifier.",
    totalTabs: tabs.length,
    eligibleTabs: eligibleTabs.length,
    completedTabs
  });

  latestSnapshots = snapshots;
  const plan = await classifyTabs(
    snapshots,
    settings,
    job.abortController.signal
  );

  throwIfAborted(job);

  postProgress(job, "validating", {
    message: "Validating recommendations.",
    totalTabs: tabs.length,
    eligibleTabs: eligibleTabs.length,
    completedTabs
  });

  return { snapshots, plan };
}

function throwIfAborted(job: ScanJob) {
  if (job.cancelled || job.abortController.signal.aborted) {
    throw new Error("Scan cancelled.");
  }
}

function postProgress(
  job: ScanJob,
  phase: ScanPhase,
  patch: Partial<ScanProgress> = {}
) {
  postPortEvent(job.port, {
    type: "scan:progress",
    progress: {
      phase,
      message: patch.message,
      totalTabs: patch.totalTabs ?? 0,
      eligibleTabs: patch.eligibleTabs ?? 0,
      completedTabs: patch.completedTabs ?? 0,
      elapsedMs: Date.now() - job.startedAt
    }
  });
}

function postPortEvent(port: chrome.runtime.Port, event: PortEvent) {
  try {
    port.postMessage(event);
  } catch {
    // The side panel may have closed while a job was finishing.
  }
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

import { ext } from "./browser";
import { getLastUndo, saveLastUndo } from "./storage";
import type { GroupingPlan, TabSemanticSnapshot, UndoSnapshot } from "./types";

export async function applyGroupingPlan(
  plan: GroupingPlan,
  snapshots: TabSemanticSnapshot[]
): Promise<UndoSnapshot> {
  const previousTabGroupByTabId: Record<number, number> = {};
  for (const snapshot of snapshots) {
    previousTabGroupByTabId[snapshot.tabId] = snapshot.groupId;
  }

  const createdGroupIds: number[] = [];

  for (const group of plan.groups) {
    if (group.tabIds.length < 2) continue;

    const groupId = await groupTabs(group.tabIds);
    createdGroupIds.push(groupId);
    await ext.tabGroups.update(groupId, {
      title: group.name,
      color: group.color,
      collapsed: false
    });
  }

  const undo: UndoSnapshot = {
    createdGroupIds,
    previousTabGroupByTabId,
    appliedAt: Date.now()
  };

  await saveLastUndo(undo);
  return undo;
}

export async function undoLastGrouping(): Promise<boolean> {
  const undo = await getLastUndo();
  if (!undo) return false;

  const entries = Object.entries(undo.previousTabGroupByTabId)
    .map(([tabId, groupId]) => ({ tabId: Number(tabId), groupId }))
    .filter(({ tabId }) => Number.isFinite(tabId));

  const ungroupTabIds = entries
    .filter(({ groupId }) => groupId === chrome.tabGroups.TAB_GROUP_ID_NONE)
    .map(({ tabId }) => tabId);

  if (ungroupTabIds.length > 0) {
    await ext.tabs.ungroup(toNonEmptyTabIds(ungroupTabIds));
  }

  const groupToTabs = new Map<number, number[]>();
  for (const { tabId, groupId } of entries) {
    if (groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) continue;
    groupToTabs.set(groupId, [...(groupToTabs.get(groupId) ?? []), tabId]);
  }

  for (const [groupId, tabIds] of groupToTabs.entries()) {
    try {
      await groupTabs(tabIds, groupId);
    } catch {
      await groupTabs(tabIds);
    }
  }

  await saveLastUndo(null);
  return true;
}

async function groupTabs(tabIds: number[], groupId?: number): Promise<number> {
  return ext.tabs.group({
    ...(typeof groupId === "number" ? { groupId } : {}),
    tabIds: toNonEmptyTabIds(tabIds)
  });
}

function toNonEmptyTabIds(tabIds: number[]): [number, ...number[]] {
  if (tabIds.length === 0) {
    throw new Error("Expected at least one tab id.");
  }

  return tabIds as [number, ...number[]];
}

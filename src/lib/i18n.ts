import type { Locale, ScanPhase } from "./types";

type Dictionary = Record<string, string>;

const en: Dictionary = {
  appTitle: "AI Tab Organizer",
  appSubtitle: "Review topic groups before changing your tabs.",
  language: "Language",
  scan: "Scan current window",
  scanning: "Scanning...",
  cancel: "Cancel",
  undo: "Undo",
  undoing: "Undoing...",
  provider: "Provider",
  apiKey: "API key",
  model: "Model",
  endpoint: "Endpoint",
  testConnection: "Test connection",
  testing: "Testing...",
  ignorePinnedTabs: "Ignore pinned tabs",
  ignoreGroupedTabs: "Ignore grouped tabs",
  titleUrlOnly: "Title and URL only",
  applyGroups: "Apply suggested groups",
  applying: "Applying...",
  tabsScanned: "{count} tabs scanned",
  groupsSuggested: "{count} groups suggested",
  extractionStatus: "Extraction status",
  full: "Full",
  fallback: "Fallback",
  blocked: "Blocked",
  error: "Error",
  scanProgress: "Scan progress",
  elapsed: "{seconds}s elapsed",
  noGroups: "No groups suggested yet.",
  confidence: "{value}% confidence",
  rationale: "Reason",
  removeGroup: "Remove group",
  removeTab: "Remove tab",
  groupName: "Group name",
  connectionOk: "Connection OK in {ms} ms.",
  connectionFailed: "Connection failed: {message}",
  cancelled: "Scan cancelled.",
  phaseIdle: "Idle",
  phaseSettings: "Loading settings",
  phaseTabs: "Reading tabs",
  phaseExtracting: "Extracting page semantics",
  phaseClassifying: "Calling classifier",
  phaseValidating: "Validating recommendations",
  phaseComplete: "Complete",
  phaseCancelled: "Cancelled",
  phaseError: "Error"
};

const zh: Dictionary = {
  appTitle: "AI 标签页整理",
  appSubtitle: "应用前先检查 AI 推荐的主题分组。",
  language: "语言",
  scan: "扫描当前窗口",
  scanning: "扫描中...",
  cancel: "取消",
  undo: "撤销",
  undoing: "撤销中...",
  provider: "服务商",
  apiKey: "API Key",
  model: "模型",
  endpoint: "接口地址",
  testConnection: "测试连接",
  testing: "测试中...",
  ignorePinnedTabs: "忽略固定标签页",
  ignoreGroupedTabs: "忽略已分组标签页",
  titleUrlOnly: "仅发送标题和 URL",
  applyGroups: "应用推荐分组",
  applying: "应用中...",
  tabsScanned: "已扫描 {count} 个标签页",
  groupsSuggested: "推荐 {count} 个分组",
  extractionStatus: "抽取状态",
  full: "完整",
  fallback: "降级",
  blocked: "受限",
  error: "错误",
  scanProgress: "扫描进度",
  elapsed: "已用 {seconds} 秒",
  noGroups: "暂时没有推荐分组。",
  confidence: "{value}% 置信度",
  rationale: "原因",
  removeGroup: "移除分组",
  removeTab: "移除标签页",
  groupName: "分组名称",
  connectionOk: "连接成功，用时 {ms} ms。",
  connectionFailed: "连接失败：{message}",
  cancelled: "扫描已取消。",
  phaseIdle: "空闲",
  phaseSettings: "加载设置",
  phaseTabs: "读取标签页",
  phaseExtracting: "抽取页面语义",
  phaseClassifying: "调用分类器",
  phaseValidating: "校验推荐结果",
  phaseComplete: "完成",
  phaseCancelled: "已取消",
  phaseError: "错误"
};

const dictionaries: Record<Locale, Dictionary> = { en, zh };

export function t(
  locale: Locale,
  key: string,
  values: Record<string, string | number> = {}
): string {
  const template = dictionaries[locale]?.[key] ?? en[key] ?? key;
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    template
  );
}

export function phaseLabel(locale: Locale, phase: ScanPhase): string {
  const key = `phase${phase.charAt(0).toUpperCase()}${phase.slice(1)}`;
  return t(locale, key);
}

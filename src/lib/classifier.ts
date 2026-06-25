import type {
  ConnectionTestResult,
  ExtensionSettings,
  GroupingPlan,
  SuggestedGroup,
  TabGroupColor,
  TabSemanticSnapshot
} from "./types";

const ALLOWED_COLORS: TabGroupColor[] = [
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange"
];

const MAX_GROUP_NAME_LENGTH = 32;

type RawPlan = {
  groups?: Array<{
    name?: unknown;
    color?: unknown;
    confidence?: unknown;
    tabIds?: unknown;
    rationale?: unknown;
  }>;
  ungroupedTabIds?: unknown;
  warnings?: unknown;
};

export async function classifyTabs(
  snapshots: TabSemanticSnapshot[],
  settings: ExtensionSettings,
  signal?: AbortSignal
): Promise<GroupingPlan> {
  if (snapshots.length < 2) {
    return {
      groups: [],
      ungroupedTabIds: snapshots.map((snapshot) => snapshot.tabId),
      warnings: ["Need at least two tabs to recommend a group."]
    };
  }

  if (!settings.apiKey.trim()) {
    return createHeuristicPlan(snapshots, [
      "No API key configured. Showing domain-based fallback groups."
    ]);
  }

  const responseText = await callChatCompletions(
    snapshots,
    settings,
    createPrompt(snapshots),
    signal
  );
  return parseAndValidatePlan(responseText, snapshots);
}

function createPrompt(snapshots: TabSemanticSnapshot[]): string {
  const tabs = snapshots.map((snapshot) => ({
    tabId: snapshot.tabId,
    title: snapshot.title,
    url: snapshot.url,
    domain: snapshot.domain,
    headings: snapshot.headings.slice(0, 8),
    summaryText: snapshot.textSample.slice(0, 1200)
  }));

  return [
    "Group browser tabs by shared user intent or topic.",
    "Return strict JSON only, with no Markdown fences.",
    "Rules:",
    "- Use only tabIds from the input.",
    "- A tab can appear in at most one group.",
    "- Each group must contain at least 2 tabs.",
    "- Prefer 2-6 useful groups over over-fragmentation.",
    "- Keep group names short, concrete, and under 32 characters.",
    `- Color must be one of: ${ALLOWED_COLORS.join(", ")}.`,
    "Schema:",
    '{"groups":[{"name":"string","color":"blue","confidence":0.8,"tabIds":[1,2],"rationale":"string"}],"ungroupedTabIds":[3],"warnings":[]}',
    "Tabs:",
    JSON.stringify({ tabs })
  ].join("\n");
}

async function callChatCompletions(
  snapshots: TabSemanticSnapshot[],
  settings: ExtensionSettings,
  prompt: string,
  externalSignal?: AbortSignal
): Promise<string> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);
  const abortHandler = () => controller.abort();
  externalSignal?.addEventListener("abort", abortHandler, { once: true });

  let response: Response;
  try {
    response = await fetch(normalizeChatCompletionsEndpoint(settings.apiEndpoint), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`
      },
      body: JSON.stringify({
        model: settings.model,
        messages: [
          {
            role: "system",
            content:
              "You are a precise browser tab clustering engine. Output strict JSON only."
          },
          { role: "user", content: prompt }
        ],
        temperature: 0.2
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("LLM request timed out after 45 seconds.");
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortHandler);
  }

  if (!response.ok) {
    throw new Error(`LLM request failed with ${response.status}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("LLM response did not include message content.");
  }

  return content;
}

export async function testChatConnection(
  settings: ExtensionSettings
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  const endpoint = normalizeChatCompletionsEndpoint(settings.apiEndpoint);

  if (!settings.apiKey.trim()) {
    return {
      ok: false,
      endpoint,
      model: settings.model,
      errorType: "auth",
      message: "Missing API key."
    };
  }

  try {
    const content = await callChatCompletions(
      [],
      settings,
      "Return only OK.",
      undefined
    );

    return {
      ok: true,
      endpoint,
      model: settings.model,
      latencyMs: Date.now() - startedAt,
      message: content.trim().slice(0, 80) || "OK"
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      endpoint,
      model: settings.model,
      latencyMs: Date.now() - startedAt,
      errorType: classifyConnectionError(message),
      message
    };
  }
}

function classifyConnectionError(
  message: string
): ConnectionTestResult["errorType"] {
  const lower = message.toLowerCase();
  if (lower.includes("401") || lower.includes("403") || lower.includes("api key")) {
    return "auth";
  }
  if (lower.includes("404") || lower.includes("endpoint")) return "endpoint";
  if (lower.includes("400") || lower.includes("model")) return "model";
  if (lower.includes("timeout") || lower.includes("aborted")) return "timeout";
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "network";
  }
  return "unknown";
}

export function normalizeChatCompletionsEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) return endpoint;

  try {
    const url = new URL(trimmed);
    const path = url.pathname.replace(/\/+$/, "");

    if (path.endsWith("/chat/completions")) return url.toString();

    if (path === "" || path === "/") {
      url.pathname = url.hostname === "api.openai.com"
        ? "/v1/chat/completions"
        : "/chat/completions";
      return url.toString();
    }

    if (path.endsWith("/v1")) {
      url.pathname = `${path}/chat/completions`;
      return url.toString();
    }

    return url.toString();
  } catch {
    return trimmed;
  }
}

function parseAndValidatePlan(
  responseText: string,
  snapshots: TabSemanticSnapshot[]
): GroupingPlan {
  const cleaned = responseText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  let raw: RawPlan;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new Error("LLM returned invalid JSON.");
  }

  return normalizeRawPlan(raw, snapshots);
}

function normalizeRawPlan(
  raw: RawPlan,
  snapshots: TabSemanticSnapshot[]
): GroupingPlan {
  const validTabIds = new Set(snapshots.map((snapshot) => snapshot.tabId));
  const assigned = new Set<number>();
  const groups: SuggestedGroup[] = [];

  for (const rawGroup of Array.isArray(raw.groups) ? raw.groups : []) {
    const tabIds = Array.isArray(rawGroup.tabIds)
      ? rawGroup.tabIds
          .filter((tabId): tabId is number => typeof tabId === "number")
          .filter((tabId) => validTabIds.has(tabId) && !assigned.has(tabId))
      : [];

    if (tabIds.length < 2) continue;

    for (const tabId of tabIds) assigned.add(tabId);

    const color = ALLOWED_COLORS.includes(
      rawGroup.color as TabGroupColor
    )
      ? (rawGroup.color as TabGroupColor)
      : "blue";

    const name =
      typeof rawGroup.name === "string" && rawGroup.name.trim()
        ? rawGroup.name.trim().slice(0, MAX_GROUP_NAME_LENGTH)
        : "Related tabs";

    groups.push({
      id: crypto.randomUUID(),
      name,
      color,
      confidence:
        typeof rawGroup.confidence === "number"
          ? Math.min(Math.max(rawGroup.confidence, 0), 1)
          : 0.7,
      tabIds,
      rationale:
        typeof rawGroup.rationale === "string" ? rawGroup.rationale : undefined
    });
  }

  const explicitlyUngrouped = Array.isArray(raw.ungroupedTabIds)
    ? raw.ungroupedTabIds.filter(
        (tabId): tabId is number =>
          typeof tabId === "number" && validTabIds.has(tabId)
      )
    : [];

  const ungroupedTabIds = Array.from(
    new Set([
      ...explicitlyUngrouped,
      ...snapshots
        .map((snapshot) => snapshot.tabId)
        .filter((tabId) => !assigned.has(tabId))
    ])
  );

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter((warning): warning is string => typeof warning === "string")
    : [];

  return { groups, ungroupedTabIds, warnings };
}

function createHeuristicPlan(
  snapshots: TabSemanticSnapshot[],
  warnings: string[] = []
): GroupingPlan {
  const byDomain = new Map<string, number[]>();

  for (const snapshot of snapshots) {
    const key = snapshot.domain || "Other";
    byDomain.set(key, [...(byDomain.get(key) ?? []), snapshot.tabId]);
  }

  const groups: SuggestedGroup[] = Array.from(byDomain.entries())
    .filter(([, tabIds]) => tabIds.length >= 2)
    .map(([domain, tabIds], index) => ({
      id: crypto.randomUUID(),
      name: domain.replace(/^www\./, "").slice(0, MAX_GROUP_NAME_LENGTH),
      color: ALLOWED_COLORS[(index + 1) % ALLOWED_COLORS.length],
      confidence: 0.45,
      tabIds,
      rationale: "Grouped by domain because no LLM API key is configured."
    }));

  const groupedTabIds = new Set(groups.flatMap((group) => group.tabIds));

  return {
    groups,
    ungroupedTabIds: snapshots
      .map((snapshot) => snapshot.tabId)
      .filter((tabId) => !groupedTabIds.has(tabId)),
    warnings
  };
}

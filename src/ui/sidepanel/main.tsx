import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  PortEvent,
  ResponseByMessageType,
  UiMessage,
  WorkerResponse
} from "../../lib/messages";
import type {
  ConnectionTestResult,
  ExtensionSettings,
  GroupingPlan,
  Locale,
  ScanProgress,
  ScanResult,
  SuggestedGroup,
  TabSemanticSnapshot
} from "../../lib/types";
import { normalizeChatCompletionsEndpoint } from "../../lib/classifier";
import { phaseLabel, t } from "../../lib/i18n";
import { applyProviderPreset, providerConfigs } from "../../lib/providers";
import { defaultSettings } from "../../lib/storage";
import "./styles.css";

type Status = "idle" | "scanning" | "applying" | "undoing" | "testing" | "error";

const emptyProgress: ScanProgress = {
  phase: "idle",
  totalTabs: 0,
  eligibleTabs: 0,
  completedTabs: 0,
  elapsedMs: 0
};

function App() {
  const [settings, setSettings] = useState<ExtensionSettings>(defaultSettings);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [editablePlan, setEditablePlan] = useState<GroupingPlan | null>(null);
  const [progress, setProgress] = useState<ScanProgress>(emptyProgress);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [connectionResult, setConnectionResult] =
    useState<ConnectionTestResult | null>(null);
  const scanPortRef = useRef<chrome.runtime.Port | null>(null);

  const locale = settings.locale;

  useEffect(() => {
    void sendMessage({ type: "settings:get" }).then(setSettings).catch(showError);
    return () => {
      scanPortRef.current?.disconnect();
    };
  }, []);

  const tabById = useMemo(() => {
    const map = new Map<number, TabSemanticSnapshot>();
    for (const snapshot of scanResult?.snapshots ?? []) {
      map.set(snapshot.tabId, snapshot);
    }
    return map;
  }, [scanResult]);

  const extractionCounts = useMemo(() => {
    const counts = { full: 0, fallback: 0, blocked: 0, error: 0 };
    for (const snapshot of scanResult?.snapshots ?? []) {
      counts[snapshot.extractionStatus] += 1;
    }
    return counts;
  }, [scanResult]);

  const busy = ["scanning", "applying", "undoing", "testing"].includes(status);

  function scan() {
    setStatus("scanning");
    setError("");
    setConnectionResult(null);
    setProgress(emptyProgress);
    setScanResult(null);
    setEditablePlan(null);

    scanPortRef.current?.disconnect();
    const port = chrome.runtime.connect({ name: "scan" });
    scanPortRef.current = port;

    port.onMessage.addListener((event: PortEvent) => {
      if (event.type === "scan:progress") {
        setProgress(event.progress);
        return;
      }

      if (event.type === "scan:result") {
        setScanResult(event.result);
        setEditablePlan(event.result.plan);
        setStatus("idle");
        setProgress((current) => ({ ...current, phase: "complete" }));
        port.disconnect();
        return;
      }

      if (event.type === "scan:error") {
        setStatus("error");
        setError(event.error);
        setProgress((current) => ({ ...current, phase: "error" }));
        port.disconnect();
        return;
      }

      if (event.type === "scan:cancelled") {
        setStatus("idle");
        setError(t(locale, "cancelled"));
        setProgress((current) => ({ ...current, phase: "cancelled" }));
        port.disconnect();
      }
    });

    port.postMessage({ type: "scan:start" });
  }

  function cancelScan() {
    scanPortRef.current?.postMessage({ type: "scan:cancel" });
  }

  async function apply(plan: GroupingPlan) {
    setStatus("applying");
    setError("");

    try {
      await sendMessage({ type: "grouping:apply", plan });
      setStatus("idle");
    } catch (applyError) {
      showError(applyError);
    }
  }

  async function undo() {
    setStatus("undoing");
    setError("");

    try {
      await sendMessage({ type: "grouping:undo" });
      setStatus("idle");
    } catch (undoError) {
      showError(undoError);
    }
  }

  async function testConnection() {
    const normalizedSettings = {
      ...settings,
      apiEndpoint: normalizeChatCompletionsEndpoint(settings.apiEndpoint)
    };
    setStatus("testing");
    setError("");
    setConnectionResult(null);

    try {
      const result = await sendMessage({
        type: "settings:testConnection",
        settings: normalizedSettings
      });
      setConnectionResult(result);
      setStatus("idle");
      if (normalizedSettings.apiEndpoint !== settings.apiEndpoint) {
        await updateSettings(normalizedSettings);
      }
    } catch (testError) {
      showError(testError);
    }
  }

  async function updateSettings(nextSettings: ExtensionSettings) {
    setSettings(nextSettings);
    try {
      const saved = await sendMessage({
        type: "settings:save",
        settings: nextSettings
      });
      setSettings(saved);
    } catch (settingsError) {
      showError(settingsError);
    }
  }

  function updateGroup(groupId: string, patch: Partial<SuggestedGroup>) {
    setEditablePlan((current) => {
      if (!current) return current;
      return {
        ...current,
        groups: current.groups.map((group) =>
          group.id === groupId ? { ...group, ...patch } : group
        )
      };
    });
  }

  function removeGroup(groupId: string) {
    setEditablePlan((current) => {
      if (!current) return current;
      const removed = current.groups.find((group) => group.id === groupId);
      return {
        ...current,
        groups: current.groups.filter((group) => group.id !== groupId),
        ungroupedTabIds: [
          ...current.ungroupedTabIds,
          ...(removed?.tabIds ?? [])
        ]
      };
    });
  }

  function removeTabFromGroup(groupId: string, tabId: number) {
    setEditablePlan((current) => {
      if (!current) return current;
      const groups = current.groups
        .map((group) =>
          group.id === groupId
            ? { ...group, tabIds: group.tabIds.filter((id) => id !== tabId) }
            : group
        )
        .filter((group) => group.tabIds.length >= 2);

      return {
        ...current,
        groups,
        ungroupedTabIds: [...current.ungroupedTabIds, tabId]
      };
    });
  }

  function showError(errorValue: unknown) {
    setStatus("error");
    setError(errorValue instanceof Error ? errorValue.message : String(errorValue));
  }

  return (
    <main className="shell">
      <header className="header">
        <div>
          <h1>{t(locale, "appTitle")}</h1>
          <p>{t(locale, "appSubtitle")}</p>
        </div>
        <label className="language">
          {t(locale, "language")}
          <select
            value={settings.locale}
            onChange={(event) =>
              void updateSettings({
                ...settings,
                locale: event.target.value as Locale
              })
            }
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </header>

      <section className="controls">
        <button className="primary" disabled={busy} onClick={scan}>
          {status === "scanning" ? t(locale, "scanning") : t(locale, "scan")}
        </button>
        {status === "scanning" ? (
          <button onClick={cancelScan}>{t(locale, "cancel")}</button>
        ) : (
          <button disabled={busy} onClick={undo}>
            {status === "undoing" ? t(locale, "undoing") : t(locale, "undo")}
          </button>
        )}
      </section>

      <section className="settings">
        <label>
          {t(locale, "provider")}
          <select
            value={settings.providerPreset}
            onChange={(event) =>
              void updateSettings(
                applyProviderPreset(
                  settings,
                  event.target.value as ExtensionSettings["providerPreset"]
                )
              )
            }
          >
            {providerConfigs.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "apiKey")}
          <input
            type="password"
            value={settings.apiKey}
            placeholder="sk-..."
            onChange={(event) =>
              void updateSettings({ ...settings, apiKey: event.target.value })
            }
          />
        </label>
        <label>
          {t(locale, "model")}
          <input
            value={settings.model}
            onChange={(event) =>
              void updateSettings({
                ...settings,
                providerPreset: "custom",
                model: event.target.value
              })
            }
          />
        </label>
        <label>
          {t(locale, "endpoint")}
          <input
            value={settings.apiEndpoint}
            onChange={(event) =>
              void updateSettings({
                ...settings,
                providerPreset: "custom",
                apiEndpoint: event.target.value
              })
            }
            onBlur={(event) => {
              const normalized = normalizeChatCompletionsEndpoint(
                event.target.value
              );
              if (normalized !== event.target.value) {
                void updateSettings({
                  ...settings,
                  apiEndpoint: normalized
                });
              }
            }}
          />
        </label>
        <button disabled={busy} onClick={() => void testConnection()}>
          {status === "testing"
            ? t(locale, "testing")
            : t(locale, "testConnection")}
        </button>
        <div className="toggles">
          <label>
            <input
              type="checkbox"
              checked={settings.ignorePinnedTabs}
              onChange={(event) =>
                void updateSettings({
                  ...settings,
                  ignorePinnedTabs: event.target.checked
                })
              }
            />
            {t(locale, "ignorePinnedTabs")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.ignoreGroupedTabs}
              onChange={(event) =>
                void updateSettings({
                  ...settings,
                  ignoreGroupedTabs: event.target.checked
                })
              }
            />
            {t(locale, "ignoreGroupedTabs")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.titleUrlOnly}
              onChange={(event) =>
                void updateSettings({
                  ...settings,
                  titleUrlOnly: event.target.checked
                })
              }
            />
            {t(locale, "titleUrlOnly")}
          </label>
        </div>
      </section>

      {connectionResult && (
        <section className={connectionResult.ok ? "notice" : "error"}>
          {connectionResult.ok
            ? t(locale, "connectionOk", {
                ms: connectionResult.latencyMs ?? 0
              })
            : t(locale, "connectionFailed", {
                message: connectionResult.message
              })}
        </section>
      )}

      {(status === "scanning" || progress.phase !== "idle") && (
        <section className="progressPanel">
          <div className="summary">
            <span>{t(locale, "scanProgress")}</span>
            <span>
              {t(locale, "elapsed", {
                seconds: Math.round(progress.elapsedMs / 1000)
              })}
            </span>
          </div>
          <div className="progressTrack">
            <div
              className="progressFill"
              style={{
                width:
                  progress.eligibleTabs > 0
                    ? `${Math.round(
                        (progress.completedTabs / progress.eligibleTabs) * 100
                      )}%`
                    : progress.phase === "complete"
                      ? "100%"
                      : "12%"
              }}
            />
          </div>
          <p>
            {phaseLabel(locale, progress.phase)}
            {progress.eligibleTabs > 0
              ? ` · ${progress.completedTabs}/${progress.eligibleTabs}`
              : ""}
          </p>
        </section>
      )}

      {error && <section className="error">{error}</section>}

      {scanResult && editablePlan && (
        <section className="results">
          <div className="summary">
            <span>
              {t(locale, "tabsScanned", { count: scanResult.snapshots.length })}
            </span>
            <span>
              {t(locale, "groupsSuggested", {
                count: editablePlan.groups.length
              })}
            </span>
          </div>

          <section className="diagnostics">
            <h2>{t(locale, "extractionStatus")}</h2>
            <div className="statusGrid">
              {(["full", "fallback", "blocked", "error"] as const).map(
                (statusKey) => (
                  <span key={statusKey}>
                    {t(locale, statusKey)}: {extractionCounts[statusKey]}
                  </span>
                )
              )}
            </div>
          </section>

          {editablePlan.warnings.length > 0 && (
            <div className="warnings">
              {editablePlan.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="groups">
            {editablePlan.groups.length === 0 && (
              <p className="empty">{t(locale, "noGroups")}</p>
            )}
            {editablePlan.groups.map((group) => (
              <article className="group" key={group.id}>
                <div className="groupHeader">
                  <span className={`colorDot ${group.color}`} />
                  <input
                    aria-label={t(locale, "groupName")}
                    value={group.name}
                    onChange={(event) =>
                      updateGroup(group.id, { name: event.target.value })
                    }
                  />
                  <span>
                    {t(locale, "confidence", {
                      value: Math.round(group.confidence * 100)
                    })}
                  </span>
                </div>
                {group.rationale && (
                  <p className="rationale">
                    {t(locale, "rationale")}: {group.rationale}
                  </p>
                )}
                <ul>
                  {group.tabIds.map((tabId) => {
                    const tab = tabById.get(tabId);
                    return (
                      <li key={tabId}>
                        <span>{tab?.title || tab?.url || `Tab ${tabId}`}</span>
                        {tab?.domain && <small>{tab.domain}</small>}
                        <button
                          className="textButton"
                          onClick={() => removeTabFromGroup(group.id, tabId)}
                        >
                          {t(locale, "removeTab")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button onClick={() => removeGroup(group.id)}>
                  {t(locale, "removeGroup")}
                </button>
              </article>
            ))}
          </div>

          <button
            className="primary wide"
            disabled={busy || editablePlan.groups.length === 0}
            onClick={() => void apply(editablePlan)}
          >
            {status === "applying"
              ? t(locale, "applying")
              : t(locale, "applyGroups")}
          </button>
        </section>
      )}
    </main>
  );
}

async function sendMessage<T extends UiMessage>(
  message: T
): Promise<ResponseByMessageType[T["type"]]> {
  const response = (await chrome.runtime.sendMessage(
    message
  )) as WorkerResponse<ResponseByMessageType[T["type"]]>;

  if (!response.ok) throw new Error(response.error);
  return response.data;
}

createRoot(document.getElementById("root")!).render(<App />);

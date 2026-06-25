import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  ResponseByMessageType,
  UiMessage,
  WorkerResponse
} from "../../lib/messages";
import type {
  ExtensionSettings,
  GroupingPlan,
  ScanResult,
  TabSemanticSnapshot
} from "../../lib/types";
import { defaultSettings } from "../../lib/storage";
import { normalizeChatCompletionsEndpoint } from "../../lib/classifier";
import "./styles.css";

type Status = "idle" | "scanning" | "applying" | "undoing" | "error";

function App() {
  const [settings, setSettings] = useState<ExtensionSettings>(defaultSettings);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    void sendMessage({ type: "settings:get" }).then(setSettings).catch(showError);
  }, []);

  const tabById = useMemo(() => {
    const map = new Map<number, TabSemanticSnapshot>();
    for (const snapshot of scanResult?.snapshots ?? []) {
      map.set(snapshot.tabId, snapshot);
    }
    return map;
  }, [scanResult]);

  async function scan() {
    setStatus("scanning");
    setError("");

    try {
      const result = await sendMessage({ type: "scan:currentWindow" });
      setScanResult(result);
      setStatus("idle");
    } catch (scanError) {
      showError(scanError);
    }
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

  function showError(errorValue: unknown) {
    setStatus("error");
    setError(errorValue instanceof Error ? errorValue.message : String(errorValue));
  }

  const busy = ["scanning", "applying", "undoing"].includes(status);

  return (
    <main className="shell">
      <header className="header">
        <div>
          <h1>AI Tab Organizer</h1>
          <p>Review topic groups before changing your tabs.</p>
        </div>
      </header>

      <section className="controls">
        <button className="primary" disabled={busy} onClick={scan}>
          {status === "scanning" ? "Scanning..." : "Scan current window"}
        </button>
        <button disabled={busy} onClick={undo}>
          {status === "undoing" ? "Undoing..." : "Undo"}
        </button>
      </section>

      <section className="settings">
        <label>
          API key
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
          Model
          <input
            value={settings.model}
            onChange={(event) =>
              void updateSettings({ ...settings, model: event.target.value })
            }
          />
        </label>
        <label>
          Endpoint
          <input
            value={settings.apiEndpoint}
            onChange={(event) =>
              void updateSettings({
                ...settings,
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
            Ignore pinned tabs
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
            Ignore grouped tabs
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
            Title and URL only
          </label>
        </div>
      </section>

      {error && <section className="error">{error}</section>}

      {scanResult && (
        <section className="results">
          <div className="summary">
            <span>{scanResult.snapshots.length} tabs scanned</span>
            <span>{scanResult.plan.groups.length} groups suggested</span>
          </div>

          {scanResult.plan.warnings.length > 0 && (
            <div className="warnings">
              {scanResult.plan.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="groups">
            {scanResult.plan.groups.map((group) => (
              <article className="group" key={group.id}>
                <div className="groupHeader">
                  <span className={`colorDot ${group.color}`} />
                  <h2>{group.name}</h2>
                  <span>{Math.round(group.confidence * 100)}%</span>
                </div>
                {group.rationale && <p className="rationale">{group.rationale}</p>}
                <ul>
                  {group.tabIds.map((tabId) => {
                    const tab = tabById.get(tabId);
                    return (
                      <li key={tabId}>
                        <span>{tab?.title || tab?.url || `Tab ${tabId}`}</span>
                        {tab?.domain && <small>{tab.domain}</small>}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
          </div>

          <button
            className="primary wide"
            disabled={busy || scanResult.plan.groups.length === 0}
            onClick={() => void apply(scanResult.plan)}
          >
            {status === "applying" ? "Applying..." : "Apply suggested groups"}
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

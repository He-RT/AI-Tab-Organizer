# Edge AI Tab Organizer - First Version Plan

## Goal

Build a Microsoft Edge-first Manifest V3 extension that scans the current window, extracts semantic snapshots for open tabs, asks an LLM to recommend topic-based tab groups, shows the recommendations to the user, and applies native Edge tab groups after confirmation. Keep the code portable for later Chrome support by using Chromium extension APIs and avoiding Edge-only features.

## Version 1 Scope

Included:

- Scan tabs in the current window.
- Extract page semantics from normal web pages.
- Fall back to title and URL for blocked or unsupported pages.
- Generate grouping recommendations with an LLM.
- Let the user review groups before applying them.
- Create native tab groups with names and colors.
- Undo the last grouping operation.
- Settings for ignoring pinned tabs, ignoring already grouped tabs, and title/URL-only mode.
- Store settings and the latest undo snapshot locally.

Excluded:

- Fully automatic background reorganization.
- Cross-window organization.
- User habit learning.
- Browsing history access.
- Edge Collections integration.
- Local model or Chrome Prompt API integration.

## Architecture

```text
manifest.json
  MV3 metadata, permissions, side panel, background service worker.

src/background/serviceWorker.ts
  Handles UI messages, tab inventory, extraction orchestration, LLM calls, group application, and undo.

src/content/extractPageSemantics.ts
  Browser-page function injected by chrome.scripting.executeScript.

src/ui/sidepanel
  User workflow: scan, review, apply, undo, settings.

src/lib/browser.ts
  Chromium extension API wrapper for Edge-first and Chrome-compatible usage.

src/lib/semantic.ts
  Snapshot types, URL injection checks, cleanup, and extraction helpers.

src/lib/classifier.ts
  Prompt construction, LLM call, JSON parsing, validation, and normalization.

src/lib/grouping.ts
  Native tab group creation, naming, coloring, and undo snapshot management.

src/lib/storage.ts
  Settings and undo persistence.

src/lib/messages.ts
  Typed message contracts between UI and service worker.
```

## Permissions

Initial MVP permissions:

```json
{
  "permissions": ["tabs", "tabGroups", "scripting", "storage", "sidePanel"],
  "host_permissions": ["<all_urls>"]
}
```

Before store submission, revisit runtime host permissions to reduce install warnings.

## Flow

1. User opens the side panel and clicks Scan.
2. Service worker queries the current window tabs.
3. Tabs are filtered based on settings.
4. Each eligible tab is converted into a `TabSemanticSnapshot`.
5. Normal `http` and `https` pages receive an injected extractor.
6. Unsupported pages fall back to title and URL.
7. The snapshots are sent to the classifier.
8. The classifier returns a validated `GroupingPlan`.
9. UI renders recommended groups.
10. User clicks Apply.
11. Extension creates native tab groups and updates names and colors.
12. Undo snapshot is saved.
13. User may undo the latest applied plan.

## Data Contracts

```ts
type TabSemanticSnapshot = {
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
  extractionStatus: "full" | "fallback" | "blocked" | "error";
  extractedAt: number;
};
```

```ts
type SuggestedGroup = {
  id: string;
  name: string;
  color: chrome.tabGroups.ColorEnum;
  confidence: number;
  tabIds: number[];
  rationale?: string;
};
```

```ts
type GroupingPlan = {
  groups: SuggestedGroup[];
  ungroupedTabIds: number[];
  warnings: string[];
};
```

```ts
type UndoSnapshot = {
  createdGroupIds: number[];
  previousTabGroupByTabId: Record<number, number>;
  appliedAt: number;
};
```

## First-Version Milestones

1. Project scaffold: MV3, TypeScript, Vite, side panel, service worker.
2. Tab inventory: current-window scan and filtering.
3. Semantic extraction: injected extractor plus fallback path.
4. LLM classifier: prompt, API call, JSON validation, error handling.
5. Grouping apply: create tab groups, name/color groups, save undo snapshot.
6. Undo: restore previous grouping state where possible.
7. Settings: API endpoint/key, model, pinned tabs, grouped tabs, title/URL-only mode.
8. QA: Edge sideload, Chrome sideload smoke test, blocked pages, 20+ tabs.

## Acceptance Criteria

- Extension can be loaded unpacked in Edge from `dist`.
- Side panel opens and scans the current window.
- Normal web pages produce semantic snapshots.
- Restricted pages do not crash scanning.
- LLM grouping recommendations are shown before changes are applied.
- Applying recommendations creates native tab groups.
- Undo restores the latest operation as closely as the extension APIs allow.
- Code builds with TypeScript and Vite.
- The same build is structurally compatible with Chrome.

## Version 1.1 Plan

Primary goal: make the first version feel debuggable and responsive in real Edge usage. The current workflow waits for scan, extraction, and classification before rendering results; this is technically simple but makes slow LLM calls look like a frozen Scan button.

### 1. Progressive Scan Status

- Split `scan:currentWindow` into observable phases:
  - Loading settings.
  - Reading current-window tabs.
  - Filtering skipped tabs.
  - Extracting page semantics.
  - Calling classifier.
  - Validating recommendations.
- Send progress events from the service worker to the side panel with counts such as `3 / 18 tabs extracted`.
- Keep the Scan button disabled while work is active, but show the current phase and elapsed time.
- Add a cancel button that aborts the active LLM request and stops queued extraction work.

### 2. Better Settings UX

- Add provider presets:
  - DeepSeek: `https://api.deepseek.com`, `deepseek-v4-flash`.
  - OpenAI: `https://api.openai.com/v1/chat/completions`, lightweight default model.
  - Custom OpenAI-compatible endpoint.
- Normalize base URLs into chat completions endpoints before saving.
- Add a `Test connection` action that sends a tiny request and reports success, model error, auth error, or network timeout.
- Store API keys locally only and never include them in exported logs.

### 3. Extraction Diagnostics

- Show how many tabs were extracted with each status:
  - `full`
  - `fallback`
  - `blocked`
  - `error`
- Add an expandable raw snapshot preview for development builds.
- Keep default LLM payload compact by sending no more than 1,200 text characters per tab.
- Add a title/URL-only scan mode indicator so users understand why page text was not read.

### 4. Real Edge QA Pass

- Load `/dist` as an unpacked extension in Edge.
- Test with:
  - 5 normal web pages.
  - 20+ mixed tabs.
  - `edge://settings`.
  - PDF or non-HTML content.
  - Already grouped tabs.
  - Pinned tabs.
- Verify service worker console logs for failed injection, fetch timeout, and grouping errors.
- Confirm `Undo` behavior after applying multiple groups.

### 5. Group Editing Before Apply

- Allow removing a tab from a suggested group before applying.
- Allow renaming a suggested group.
- Allow dropping a whole suggested group.
- Keep edited plans validated before calling `tabs.group`.

### 6. Implementation Order

1. Add a long-lived `runtime.Port` between side panel and service worker for progress updates.
2. Introduce `ScanJob` state in the service worker with abort support.
3. Refactor extraction to report per-tab completion.
4. Add provider presets and connection testing.
5. Add diagnostics and raw snapshot preview.
6. Run Edge manual QA and capture findings in `QA.md`.
7. Add pre-apply group editing.

### Version 1.1 Acceptance Criteria

- Scan shows visible phase progress within 500 ms.
- User can cancel an active scan.
- DeepSeek preset works with `https://api.deepseek.com` and `deepseek-v4-flash`.
- Connection test clearly distinguishes auth, model, endpoint, and timeout failures.
- UI shows extraction status counts.
- User can rename or remove suggested groups before applying.
- Edge manual QA notes are saved in `QA.md`.

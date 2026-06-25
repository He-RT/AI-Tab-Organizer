import { ext } from "./browser";
import type { ExtensionSettings, TabSemanticSnapshot } from "./types";

type ExtractedPageSemantics = {
  title: string;
  metaDescription?: string;
  ogTitle?: string;
  ogDescription?: string;
  headings: string[];
  textSample: string;
  language?: string;
};

const BLOCKED_PROTOCOLS = new Set([
  "chrome:",
  "edge:",
  "about:",
  "devtools:",
  "chrome-extension:",
  "moz-extension:"
]);

export function canInject(url?: string): boolean {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function getDomain(url?: string): string {
  if (!url) return "";

  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function isBlockedUrl(url?: string): boolean {
  if (!url) return true;

  try {
    return BLOCKED_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return true;
  }
}

export function createFallbackSnapshot(
  tab: chrome.tabs.Tab,
  status: TabSemanticSnapshot["extractionStatus"]
): TabSemanticSnapshot {
  return {
    tabId: tab.id ?? -1,
    windowId: tab.windowId,
    groupId: tab.groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE,
    pinned: tab.pinned ?? false,
    url: tab.url ?? "",
    domain: getDomain(tab.url),
    title: tab.title ?? "",
    headings: [],
    textSample: "",
    extractionStatus: status,
    extractedAt: Date.now()
  };
}

export function collectPageSemanticsInPage(): ExtractedPageSemantics {
  const meta = (selector: string) =>
    document.querySelector(selector)?.getAttribute("content")?.trim() || "";

  const headings = Array.from(document.querySelectorAll("h1,h2,h3"))
    .map((element) => element.textContent?.replace(/\s+/g, " ").trim())
    .filter((text): text is string => Boolean(text))
    .slice(0, 20);

  const textSample = (document.body?.innerText ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 5000);

  return {
    title: document.title,
    metaDescription: meta('meta[name="description"]'),
    ogTitle: meta('meta[property="og:title"]'),
    ogDescription: meta('meta[property="og:description"]'),
    headings,
    textSample,
    language: document.documentElement.lang || undefined
  };
}

export async function extractTabSnapshot(
  tab: chrome.tabs.Tab,
  settings: ExtensionSettings
): Promise<TabSemanticSnapshot> {
  if (!tab.id) return createFallbackSnapshot(tab, "blocked");
  if (settings.titleUrlOnly) return createFallbackSnapshot(tab, "fallback");
  if (!canInject(tab.url) || isBlockedUrl(tab.url)) {
    return createFallbackSnapshot(tab, "blocked");
  }

  try {
    const [injectionResult] = await withTimeout(
      ext.scripting.executeScript({
        target: { tabId: tab.id },
        func: collectPageSemanticsInPage
      }),
      5_000,
      "Page semantic extraction timed out."
    );

    const page = injectionResult.result;
    if (!page) return createFallbackSnapshot(tab, "fallback");

    return {
      ...createFallbackSnapshot(tab, "full"),
      title: page.title || tab.title || "",
      metaDescription: page.metaDescription,
      ogTitle: page.ogTitle,
      ogDescription: page.ogDescription,
      headings: page.headings,
      textSample: page.textSample,
      language: page.language
    };
  } catch {
    return createFallbackSnapshot(tab, "error");
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

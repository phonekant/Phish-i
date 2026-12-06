// Sends a tab to the block page when the website check (domains/background.js) finds a fake website.
// The website check saves its result for each tab in chrome.storage.session as "tab_<tabId>".
// It runs only when the user has protection and "Fake website check" on.

import { WEBSITE_BLOCK_READY } from "../config.js";

// Sites that the user chose to open anyway. They are kept until the browser closes.
export const ALLOWED_KEY = "phishiAllowedSites";

// The same start as the "danger" level for emails. Known phishing sites score 100, lookalike letters
// 95, a real name at the start of a different website 80, and a brand name with added words 75.
// Similar spelling scores 50 to 89, and only the closest spellings reach 65.
export const BLOCK_FROM = 65;

export function blockPageURL(url) {
  return chrome.runtime.getURL(`src/block/block.html?url=${encodeURIComponent(url)}`);
}

export function initWebsiteGuard() {
  if (!WEBSITE_BLOCK_READY) return;
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "session") return;
    for (const [key, { newValue: result }] of Object.entries(changes)) {
      if (!key.startsWith("tab_") || result?.status !== "complete" || !(result.riskScore >= BLOCK_FROM)) continue;
      const { [ALLOWED_KEY]: allowed = [] } = await chrome.storage.session.get(ALLOWED_KEY);
      if (allowed.includes(result.hostname)) continue;
      // The check can take some time. Do not move the tab if the user already left that page.
      // pendingUrl is the address while it still loads; the check starts before the page loads.
      const tab = await chrome.tabs.get(result.tabId).catch(() => null);
      if (tab?.url !== result.url && tab?.pendingUrl !== result.url) continue;
      await chrome.tabs.update(result.tabId, { url: blockPageURL(result.url) });
    }
  });
}

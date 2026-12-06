// Sends a tab to the block page when the website check (domains/background.js) finds a fake website.
// The website check saves its result for each tab in chrome.storage.session as "tab_<tabId>".
// It runs only when the user has protection and "Fake website check" on.

import { WEBSITE_BLOCK_READY } from "../config.js";
import { getTrustedDomains } from "../../domains/backend/trustedDomains.js";

// Sites that the user chose to open anyway. They are kept until the browser closes.
export const ALLOWED_KEY = "phishiAllowedSites";

// The same start as the "danger" level for emails. Known phishing sites score 100, lookalike letters
// 95, a real name at the start of a different website 80, and a brand name with added words 75.
// Similar spelling scores 50 to 89, and only the closest spellings reach 65.
export const BLOCK_FROM = 65;

// The page is blocked only when the website it copies is one of the most visited websites. Scammers
// copy well-known brands. Without this limit, the check blocked 118 of 1,000 real websites (ranks
// 900,000 to 1,000,000 in Tranco), because they look like other unknown websites. With the top
// 10,000, it blocked 9. The top 1,000 blocked 3, but it does not include banks such as chase.com
// (rank 4,601) or wellsfargo.com (4,433). Results under the limit still show in the popup.
export const BLOCK_TOP = 10000;

export function blockPageURL(url, real) {
  const params = new URLSearchParams({ url, ...(real ? { real } : {}) });
  return chrome.runtime.getURL(`src/block/block.html?${params}`);
}

// The most visited websites, from the Tranco list that the website check already loaded (in rank order).
let topSites = null;
async function defaultTopSites() {
  if (!topSites) topSites = new Set((await getTrustedDomains()).domains.slice(0, BLOCK_TOP));
  return topSites;
}

// The well-known website that the result copies, or null when the page must not be blocked.
async function copiedSite(result, getTop) {
  if (result.verdict === "known-phishing") return result.impersonatedDomains?.[0] ?? "";
  const top = await getTop();
  return result.impersonatedDomains?.find((domain) => top.has(domain)) ?? null;
}

export function initWebsiteGuard({ getTopSites = defaultTopSites } = {}) {
  if (!WEBSITE_BLOCK_READY) return;
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "session") return;
    for (const [key, { newValue: result }] of Object.entries(changes)) {
      if (!key.startsWith("tab_") || result?.status !== "complete" || !(result.riskScore >= BLOCK_FROM)) continue;
      const { [ALLOWED_KEY]: allowed = [] } = await chrome.storage.session.get(ALLOWED_KEY);
      if (allowed.includes(result.hostname)) continue;
      const real = await copiedSite(result, getTopSites).catch(() => null);
      if (real === null) continue;
      // The check can take some time. Do not move the tab if the user already left that page.
      // pendingUrl is the address while it still loads; the check starts before the page loads.
      const tab = await chrome.tabs.get(result.tabId).catch(() => null);
      if (tab?.url !== result.url && tab?.pendingUrl !== result.url) continue;
      await chrome.tabs.update(result.tabId, { url: blockPageURL(result.url, real) });
    }
  });
}

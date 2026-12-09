// Sends a tab to the block page when the website check (domains/background.js) finds a fake website.
// The website check saves its result for each tab in chrome.storage.session as "tab_<tabId>".
// It runs only when the user has protection and "Fake website check" on.

import { WEBSITE_BLOCK_READY } from "../config.js";
import { getTrustedDomains } from "../../domains/backend/trustedDomains.js";
import { getRegistrableDomain } from "../../domains/backend/publicSuffix.js";
import { scoreRisk } from "../../domains/backend/riskScorer.js";

// Sites that the user chose to open anyway. They are kept until the browser closes.
export const ALLOWED_KEY = "phishiAllowedSites";

// The same start as the "danger" level for emails. Known phishing sites score 100, lookalike letters
// 95, a real address at the start of a different website 80, and a brand name with added words 75.
// Similar spelling scores 50 to 89, and only the closest spellings reach 65. The number 0 in place
// of the letter o scores 65. A brand name alone at the start of a different website scores 60.
export const BLOCK_FROM = 65;

// The page is blocked only when the website it copies is one of the most visited websites. Scammers
// copy well-known brands. Without this limit, the check blocked 144 of 1,000 real websites (ranks
// 900,000 to 1,000,000 in Tranco), because they look like other unknown websites. With the top
// 10,000 and MIN_BRAND, it blocked 10. The top 1,000 does not include banks such as chase.com
// (rank 4,601) or wellsfargo.com (4,433). Results under the limit still show in the popup.
export const BLOCK_TOP = 10000;

function blockPageURL({ url, riskScore }, { domain, reason, alternatives }) {
  const params = new URLSearchParams({ url, score: String(riskScore), reason });
  if (domain) params.set("real", domain);
  for (const alternative of alternatives) params.append("alternative", alternative);
  return chrome.runtime.getURL(`src/block/block.html?${params}`);
}

// Brand names of 1 or 2 letters (l.ink, ex.co, e.leclerc) match parts of many real addresses.
// With them, the check blocked 18 of 1,000 real websites; without them, 10. A limit of 4 blocked 8,
// but it does not include ups.com, dhl.com or irs.gov, which scammers often copy.
export const MIN_BRAND = 3;

// The most visited websites and their rank, from the Tranco list that the website check already loaded.
let topSites = null;
async function defaultTopSites() {
  if (!topSites) topSites = new Map((await getTrustedDomains()).domains.slice(0, BLOCK_TOP).map((domain, i) => [domain, i]));
  return topSites;
}

// Each match of Caroline's check (domains/backend/detector.js) with the score of that match alone.
function matchesOf(result) {
  return [
    ...(result.homographsquattingMatches ?? []).map((domain) => [domain, "lookalike-letters", { homographsquattingMatches: [domain] }]),
    ...(result.levelsquattingMatches ?? []).map((match) => [match.domain, "misleading-address", { levelsquattingMatches: [match] }]),
    ...(result.typosquattingMatches ?? []).map((match) => [match.domain, "similar-spelling", { typosquattingMatches: [match] }]),
    ...(result.combosquattingMatches ?? []).map((match) => [match.domain, "brand-with-extra-words", { combosquattingMatches: [match] }]),
    ...(result.homographsquattingVisualLookalikeMatches ?? []).map((domain) => [domain, "lookalike-number", { homographsquattingVisualLookalikeMatches: [domain] }]),
  ].map(([domain, reason, one]) => ({ domain, reason, score: scoreRisk(one).riskScore }));
}

// The primary match and alternate destinations, or null when the page stays open.
// For lookalikes, keep only well-known domains that individually meet the blocking threshold.
// Use the strongest match for the explanation, with popularity breaking ties.
async function copiedSite(result, getTop) {
  if (result.verdict === "known-phishing") {
    const [domain = "", ...alternatives] = new Set(result.impersonatedDomains);
    return { domain, alternatives, reason: "known-phishing" };
  }
  const matches = matchesOf(result).filter(({ domain, score }) =>
    score >= BLOCK_FROM && (getRegistrableDomain(domain) ?? domain).split(".")[0].length >= MIN_BRAND);
  if (!matches.length) return null;
  const top = await getTop();
  const copied = matches.filter(({ domain }) => top.has(domain));
  copied.sort((a, b) => b.score - a.score || top.get(a.domain) - top.get(b.domain));
  const [primary, ...otherMatches] = copied;
  if (!primary) return null;
  const alternatives = [...new Set(otherMatches.map(({ domain }) => domain))]
    .filter((domain) => domain !== primary.domain);
  return { ...primary, alternatives };
}

async function blockingMatch(result, getTopSites = defaultTopSites) {
  if (!WEBSITE_BLOCK_READY || !(result.riskScore >= BLOCK_FROM)) return null;
  const { [ALLOWED_KEY]: allowed = [] } = await chrome.storage.session.get(ALLOWED_KEY);
  return allowed.includes(result.hostname) ? null : copiedSite(result, getTopSites).catch(() => null);
}

export async function websiteToBlock(result) {
  return (await blockingMatch(result))?.domain ?? null;
}

export function initWebsiteGuard({ getTopSites = defaultTopSites, onWebsiteOpen } = {}) {
  if (!WEBSITE_BLOCK_READY && !onWebsiteOpen) return;
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "session") return;
    for (const [key, { newValue: result }] of Object.entries(changes)) {
      if (!key.startsWith("tab_") || result?.status !== "complete") continue;
      const match = await blockingMatch(result, getTopSites);
      if (match === null) {
        onWebsiteOpen?.(result);
        continue;
      }
      // The check can take some time. Do not move the tab if the user already left that page.
      // pendingUrl is the address while it still loads; the check starts before the page loads.
      const tab = await chrome.tabs.get(result.tabId).catch(() => null);
      if (tab?.url !== result.url && tab?.pendingUrl !== result.url) continue;
      // The tab can also close between the check above and this call. That is normal cleanup:
      // Chrome then answers "No tab with id". Any other failure is still logged.
      await chrome.tabs.update(result.tabId, { url: blockPageURL(result, match) }).catch((error) => {
        if (!/^No tab with id/.test(error?.message ?? "")) console.error("[Phish-i] Could not open the block page:", error);
      });
    }
  });
}

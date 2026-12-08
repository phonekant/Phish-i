// The toolbar badge and fish for every tab. This is the only place that decides what they show,
// so the Gmail email score and trackers never touch the icon.
//
// Priority for a tab:
//   1. Protection off                        -> no badge, asleep fish
//   2. The email open in this Gmail tab:
//        checked by the model                -> its score, in its level colour, with its fish mood
//        rules-only (the model didn't run)   -> "!" (not a number, so it can't be mistaken for a
//                                               model score), careful colour, at most the wary fish
//        being checked, or the check failed  -> no badge, happy fish (never the previous email's score)
//   3. A completed website check             -> briefly show the score if the website stays open
//   4. Nothing                               -> no badge, happy fish
//
// Trackers never put a number on the icon: the running total is shown in the popup only.

import { LEVELS, levelOf } from "../scoring/levels.js";
import { getSettings } from "../settings.js";
import { DOMAIN_DETECTION_READY } from "../config.js";

const WEBSITE_FLASH_MS = 1500;
const websiteFlashes = new Map();

// { [tabId]: { pageId, seq, state, messageId, result? } }: the email open in each Gmail tab.
// state: none | pending | result | unavailable | signedOut | off | error (see src/content/active-email.js)
export const EMAIL_BY_TAB_KEY = "phishiEmailByTab";
export const RECENT_KEY = "phishiRecent"; // recent email results (see module.js)
export const GMAIL_ORIGIN = "https://mail.google.com/";
export const RULES_ONLY_BADGE = "!";

// The toolbar fish: happy, wary or alarmed for the open email; asleep when protection is off.
export function fishIcon(mood) {
  return Object.fromEntries([16, 32, 48, 128].map((size) => [size, `/src/icons/fish-${mood}-${size}.png`]));
}

/** The level to show for a result. A rules-only result never goes past "careful". */
export function shownLevel(risk) {
  const level = levelOf(risk.score);
  if (risk.source === "model" || level.name !== "danger") return level;
  return LEVELS.find((l) => l.name === "careful");
}

/** The email state of a tab, only if the tab is (still) on Gmail. */
export async function emailStateFor(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url?.startsWith(GMAIL_ORIGIN)) return null;
  const { [EMAIL_BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(EMAIL_BY_TAB_KEY);
  return byTab[tabId] ?? null;
}

/** What the badge should show for a tab. Pure decision, no chrome.action calls. */
export async function badgeFor(tabId) {
  const settings = await getSettings();
  if (!settings.enabled) return { text: "", color: null, mood: "asleep" };

  const email = settings.email ? await emailStateFor(tabId) : null;
  if (email?.state === "result" && email.result?.risk) {
    const level = shownLevel(email.result.risk);
    return { text: String(email.result.risk.score), color: level.badge, mood: level.mood };
  }
  if (email?.state === "unavailable" && email.result?.risk) {
    const careful = LEVELS.find((l) => l.name === "careful");
    return { text: RULES_ONLY_BADGE, color: careful.badge, mood: shownLevel(email.result.risk).mood };
  }
  // An email is open but has no score yet (or its check failed): show nothing rather than a
  // number that belongs to something else.
  if (email?.state === "pending" || email?.state === "error") return { text: "", color: null, mood: "happy" };

  const flash = settings.website && DOMAIN_DETECTION_READY ? websiteFlashes.get(tabId) : null;
  if (flash) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if ((tab?.pendingUrl || tab?.url) === flash.url && websiteFlashes.get(tabId) === flash) {
      return { text: String(flash.riskScore), color: flash.color, mood: "happy" };
    }
  }

  return { text: "", color: null, mood: "happy" };
}

export function flashWebsiteBadge({ tabId, url, riskScore }) {
  if (!Number.isInteger(tabId) || tabId < 0 || !Number.isFinite(riskScore) || riskScore < 0 || riskScore > 65) return;
  const color = LEVELS[riskScore < 29 ? 0 : 1].badge;
  const flash = { url, riskScore, color };
  websiteFlashes.set(tabId, flash);
  setTimeout(() => {
    if (websiteFlashes.get(tabId) !== flash) return;
    websiteFlashes.delete(tabId);
    refreshBadge(tabId);
  }, WEBSITE_FLASH_MS);
  return refreshBadge(tabId);
}

export async function refreshBadge(tabId) {
  if (typeof tabId !== "number" || tabId < 0) return;
  const { text, color, mood } = await badgeFor(tabId);
  // A tab can close while this runs; Chrome then rejects these calls, which is fine.
  const calls = [
    chrome.action.setBadgeText({ tabId, text }),
    chrome.action.setIcon({ tabId, path: fishIcon(mood) }),
  ];
  if (color) calls.push(chrome.action.setBadgeBackgroundColor({ tabId, color }));
  await Promise.all(calls.map((p) => Promise.resolve(p).catch(() => {})));
}

export async function refreshAllBadges() {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => refreshBadge(tab.id)));
}

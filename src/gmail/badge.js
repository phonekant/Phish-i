// The toolbar badge and fish for every tab. This is the only place that decides what they show,
// so the Gmail email score and David's tracker count never fight over the icon.
//
// Priority for a tab:
//   1. Protection off                      -> no badge, asleep fish
//   2. An email open in this tab           -> its score, in its level colour, with its fish mood
//   3. Trackers recorded for this tab      -> David's count, in his colour, happy fish
//   4. Nothing                             -> no badge, happy fish
//
// David's trackers/background.js still writes the badge itself when it records a tracker. The
// Gmail module calls refreshBadge() again shortly after his write (see module.js), so the rule
// above always wins without changing his file.

import { levelOf } from "../scoring/levels.js";
import { getSettings } from "../settings.js";

export const BY_TAB_KEY = "phishiByTab"; // { [tabId]: messageId } of the email open in each tab
export const RECENT_KEY = "phishiRecent"; // recent email results (see module.js)
export const TRACKER_BADGE_COLOR = "#D9534F"; // David's badge colour in trackers/background.js
export const trackersKey = (tabId) => `trackers_tab_${tabId}`;

// The toolbar fish: happy, wary or alarmed for the open email; asleep when protection is off.
export function fishIcon(mood) {
  return Object.fromEntries([16, 32, 48, 128].map((size) => [size, `/src/icons/fish-${mood}-${size}.png`]));
}

// The result of the email open in this tab, if any.
async function emailFor(tabId) {
  const { [BY_TAB_KEY]: byTab = {}, [RECENT_KEY]: recent = [] } = await chrome.storage.session.get([BY_TAB_KEY, RECENT_KEY]);
  const messageId = byTab[tabId];
  return messageId ? recent.find((r) => r.messageId === messageId) ?? null : null;
}

/** What the badge should show for a tab. Pure decision, no chrome.action calls. */
export async function badgeFor(tabId) {
  const settings = await getSettings();
  if (!settings.enabled) return { text: "", color: null, mood: "asleep" };

  const email = settings.email ? await emailFor(tabId) : null;
  if (email?.risk) {
    const level = levelOf(email.risk.score);
    return { text: String(email.risk.score), color: level.badge, mood: level.mood };
  }

  const key = trackersKey(tabId);
  const { [key]: trackers = [] } = await chrome.storage.session.get(key);
  if (settings.trackers && trackers.length) return { text: String(trackers.length), color: TRACKER_BADGE_COLOR, mood: "happy" };
  return { text: "", color: null, mood: "happy" };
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

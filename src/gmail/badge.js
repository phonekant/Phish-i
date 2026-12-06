// The toolbar badge and fish for every tab. This is the only place that decides what they show,
// so the Gmail email score and David's tracker count never fight over the icon.
//
// Priority for a tab:
//   1. Protection off                        -> no badge, asleep fish
//   2. The email open in this Gmail tab:
//        checked by the model                -> its score, in its level colour, with its fish mood
//        rules-only (the model didn't run)   -> "!" (not a number, so it can't be mistaken for a
//                                               model score), careful colour, at most the wary fish
//        being checked, or the check failed  -> no badge, happy fish (never the previous email's score)
//   3. Trackers recorded for this tab        -> David's count, in his colour, happy fish
//   4. Nothing                               -> no badge, happy fish
//
// David's trackers/background.js still writes the badge itself when it records a tracker. The
// Gmail module calls refreshBadge() again shortly after his write (see module.js), so the rule
// above always wins without changing his file.

import { LEVELS, levelOf } from "../scoring/levels.js";
import { getSettings } from "../settings.js";

// { [tabId]: { pageId, seq, state, messageId, result? } }: the email open in each Gmail tab.
// state: none | pending | result | unavailable | signedOut | off | error (see src/content/active-email.js)
export const EMAIL_BY_TAB_KEY = "phishiEmailByTab";
export const RECENT_KEY = "phishiRecent"; // recent email results (see module.js)
export const TRACKER_BADGE_COLOR = "#D9534F"; // David's badge colour in trackers/background.js
export const trackersKey = (tabId) => `trackers_tab_${tabId}`;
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

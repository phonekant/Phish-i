// The toolbar badge and fish for every tab. This is the only place that decides what they show,
// so the Gmail email score and trackers never touch the icon.
//
// Priority for a tab:
//   1. Protection off                        -> no badge, asleep fish
//   2. The email open in this Gmail tab:
//        checked by the model                -> its score, in its level colour, with its fish mood
//        rules-only (the model didn't run)   -> "!" (not a number, so it can't be mistaken for a
//                                               model score), careful colour, at most the wary fish
//        being checked                       -> "…" in a neutral badge, happy fish
//        the check failed                    -> no badge, happy fish (never the previous email's score)
//   3. A completed website check             -> show the score while the website stays open
//   4. Nothing                               -> no badge, happy fish
//
// Trackers never put a number on the icon: the running total is shown in the popup only.

import { LEVELS, levelOf, websiteBadgeLevel } from "../scoring/levels.js";
import { getSettings } from "../settings.js";
import { DOMAIN_DETECTION_READY } from "../config.js";
import { websiteToBlock } from "../block/guard.js";

// { [tabId]: { pageId, seq, state, messageId, result? } }: the email open in each Gmail tab.
// state: none | pending | result | unavailable | signedOut | off | error (see src/content/active-email.js)
export const EMAIL_BY_TAB_KEY = "phishiEmailByTab";
export const RECENT_KEY = "phishiRecent"; // recent email results (see module.js)
export const GMAIL_ORIGIN = "https://mail.google.com/";
export const RULES_ONLY_BADGE = "!";
export const PENDING_BADGE = "…";
export const PENDING_BADGE_COLOR = "#5f6368";

// The toolbar fish: happy, wary or alarmed for the open email; asleep when protection is off.
export function fishIcon(mood) {
  return Object.fromEntries([16, 32, 48, 128].map((size) => [size, `/src/icons/fish-${mood}-${size}.png`]));
}

/** The level to show for a result. A rules-only result never goes past "careful". */
export const SPAM_BADGE = "SPAM";

/** Spam with a low phishing score shows "Be careful", so a spam email is never green. */
export function shownLevel(risk) {
  const level = levelOf(risk.score);
  if (risk.spam && level.name === "low") return LEVELS.find((l) => l.name === "careful");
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
    const { risk } = email.result;
    const level = shownLevel(risk);
    // The number is the phishing score. A spam email with a low phishing score shows SPAM instead.
    const text = risk.spam && levelOf(risk.score).name === "low" ? SPAM_BADGE : String(risk.score);
    return { text, color: level.badge, mood: level.mood };
  }
  if (email?.state === "unavailable" && email.result?.risk) {
    const careful = LEVELS.find((l) => l.name === "careful");
    return { text: RULES_ONLY_BADGE, color: careful.badge, mood: shownLevel(email.result.risk).mood };
  }
  // An email is open and currently being evaluated: show an ellipsis where the score will appear.
  if (email?.state === "pending") {
    return { text: PENDING_BADGE, color: PENDING_BADGE_COLOR, mood: "happy" };
  }
  // Check failed: show nothing rather than a number that belongs to something else.
  if (email?.state === "error") return { text: "", color: null, mood: "happy" };

  if (settings.website && DOMAIN_DETECTION_READY) {
    const key = `tab_${tabId}`;
    const { [key]: result } = await chrome.storage.session.get(key);
    const score = result?.riskScore;
    const level = websiteBadgeLevel(score);
    if (result?.status === "complete" && level && await websiteToBlock(result) === null) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if ((tab?.pendingUrl || tab?.url) === result.url) {
        return { text: String(score), color: level.badge, mood: "happy" };
      }
    }
  }

  return { text: "", color: null, mood: "happy" };
}

// A tab can close while its toolbar update runs. Chrome then answers "No tab with id", which is
// normal cleanup; any other failure is still logged.
const closedTab = (error) => /^No tab with id/.test(error?.message ?? "");
function reportUnlessClosed(error) {
  if (error && !closedTab(error)) console.error("[Phish-i] Toolbar update failed:", error);
}

// setIcon with icon paths must take a callback that reads chrome.runtime.lastError: its promise
// form still makes Chrome log "Unchecked runtime.lastError: No tab with id" for a closed tab.
const setTabIcon = (tabId, path) =>
  new Promise((resolve) => chrome.action.setIcon({ tabId, path }, () => { reportUnlessClosed(chrome.runtime.lastError); resolve(); }));

export async function refreshBadge(tabId) {
  if (typeof tabId !== "number" || tabId < 0) return;
  const { text, color, mood } = await badgeFor(tabId);
  const calls = [
    chrome.action.setBadgeText({ tabId, text }).catch(reportUnlessClosed),
    setTabIcon(tabId, fishIcon(mood)),
  ];
  if (color) calls.push(chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(reportUnlessClosed));
  await Promise.all(calls);
}

export async function refreshAllBadges() {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => refreshBadge(tab.id)));
}

// Gmail module (Eddy): sign-in, Gmail API retrieval, email analysis, and the toolbar badge.
// Loaded by the service-worker entry src/background.js, which calls init().

import { signIn, signOut, isSignedIn, NotSignedInError } from "./auth.js";
import { getMessage, getLatestMessageIdInThread, countMessagesFrom } from "./api.js";
import { parseMessage } from "./parse.js";
import { scoreEmail } from "../scoring/score.js";
import { runClassifier } from "../classifier/client.js";
import { levelOf } from "../scoring/levels.js";
import { getSettings, SETTINGS_KEY } from "../settings.js";
import { DEV_SCORE_OVERRIDE } from "../config.js";
import { BY_TAB_KEY, RECENT_KEY, fishIcon, refreshBadge, refreshAllBadges } from "./badge.js";

// Small in-memory cache so re-opening the same email doesn't re-hit the API.
const cache = new Map();
const MAX_RECENT = 10; // RECENT_KEY / BY_TAB_KEY: see badge.js

// Debug logging for the service worker console. Never logs bodies, links, or tokens.
const DEBUG = true;
const log = (stage, info) => DEBUG && console.info(`[Phish-i] ${stage}`, info ?? "");

async function fetchMessage(id) {
  try {
    return { raw: await getMessage(id), resolvedFromThread: false };
  } catch (err) {
    if (err.status !== 400 && err.status !== 404) throw err;
    // The page gave us a thread ID. Use the newest message in that thread.
    log("2b. id is not a message id, trying as thread id", { id, status: err.status });
    const latest = await getLatestMessageIdInThread(id);
    if (!latest) throw err;
    return { raw: await getMessage(latest), resolvedFromThread: true };
  }
}

async function analyzeEmail(messageId) {
  if (cache.has(messageId)) return cache.get(messageId);

  const { raw, resolvedFromThread } = await fetchMessage(messageId);
  log("2. fetched from Gmail API", {
    requestedId: messageId, messageId: raw.id, threadId: raw.threadId, resolvedFromThread,
    headerCount: raw.payload?.headers?.length ?? 0, labelIds: raw.labelIds,
  });

  const email = parseMessage(raw);
  log("3. parsed", {
    fromDomain: email.from.domain, replyToDomain: email.replyTo?.domain ?? null,
    auth: email.auth, bodyChars: email.text.length, links: email.links.length, attachments: email.attachments.length,
  });

  const prior = await countMessagesFrom(email.from.address).catch(() => undefined);
  let classifier = null;
  let classifierError = null;
  try {
    classifier = await runClassifier(email);
  } catch (error) {
    classifierError = 'The local classifier is unavailable. This result uses the email rules only.';
    log('classifier unavailable', { error:error.message });
  }
  const heuristic = scoreEmail(email, { priorMessagesFromSender: prior });
  const scored = classifier
    ? scoreEmail(email, { priorMessagesFromSender: prior, classifierProb:classifier.probability })
    : heuristic;
  log("4. scored", { score: scored.score, level: scored.level, signals: scored.reasons.map((r) => r.id) });

  const result = {
    messageId: raw.id, threadId: raw.threadId, resolvedFromThread,
    from: email.from, subject: email.subject,
    parsed: { auth: email.auth, links: email.links.length, attachments: email.attachments.length, replyTo: email.replyTo?.address ?? null },
    ...scored,
    classifier,
    classifierError,
    heuristicScore: heuristic.score,
    risk: riskOf(classifier, scored),
  };
  cache.set(messageId, result);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  await saveRecent(result);
  return result;
}

// The popup and the badge show one score. The classifier score is the main verdict.
// The rule score is used only when the classifier is unavailable.
function riskOf(classifier, scored) {
  // DEV ONLY: forces a score so the levels can be demonstrated. Off (null) by default; the tests
  // and scripts/package_extension.py refuse anything else. See src/config.js.
  if (DEV_SCORE_OVERRIDE !== null) {
    return { score: DEV_SCORE_OVERRIDE, level: levelOf(DEV_SCORE_OVERRIDE).name, source: "model", devOverride: true };
  }
  const score = classifier ? classifier.score : Math.max(1, scored.score);
  return { score, level: levelOf(score).name, source: classifier ? "model" : "rules" };
}

// Keeps the last few results in session storage (cleared when Chrome closes).
// This is the contract between detection and UI: any future popup can render from it.
async function saveRecent(result) {
  const { [RECENT_KEY]: recent = [] } = await chrome.storage.session.get(RECENT_KEY);
  const entry = { ...result, subject: result.subject.slice(0, 80), analyzedAt: Date.now() };
  const next = [entry, ...recent.filter((r) => r.messageId !== result.messageId)].slice(0, MAX_RECENT);
  await chrome.storage.session.set({ [RECENT_KEY]: next });
}

// The popup shows the email that was opened last in the current tab.
async function rememberTab(tabId, messageId) {
  if (tabId == null) return;
  const { [BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(BY_TAB_KEY);
  await chrome.storage.session.set({ [BY_TAB_KEY]: { ...byTab, [tabId]: messageId } });
}

const handlers = {
  "phishi:signIn": async () => { await signIn(); return { signedIn: true }; },
  "phishi:signOut": async () => {
    await signOut();
    cache.clear();
    await chrome.storage.session.remove(RECENT_KEY);
    await refreshAllBadges(); // no email scores on the icon after sign-out
    return { signedIn: false };
  },
  "phishi:status": async () => ({ signedIn: await isSignedIn() }),
  "phishi:analyzeEmail": async ({ messageId, idSource }, sender) => {
    log("1. content script detected email", { messageId, idSource, tabId: sender.tab?.id });
    const settings = await getSettings();
    if (!settings.enabled || !settings.email) return { off: true };
    const result = await analyzeEmail(messageId);
    await rememberTab(sender.tab?.id, result.messageId);
    await refreshBadge(sender.tab?.id);
    return result;
  },
};

// The default fish (tabs without their own icon) sleeps only when protection is off.
function setDefaultFish(settings) {
  return chrome.action.setIcon({ path: fishIcon(settings.enabled ? "happy" : "asleep") }).catch(() => {});
}

// David's module writes the badge when it records a tracker. Re-apply the shared rule just after
// his write, so an open email's score stays on the Gmail tab and protection-off stays cleared.
const TRACKER_PREFIX = "trackers_tab_";
const BADGE_REFRESH_DELAY_MS = 150;
const pendingRefresh = new Map();
function refreshSoon(tabId) {
  clearTimeout(pendingRefresh.get(tabId));
  pendingRefresh.set(tabId, setTimeout(() => { pendingRefresh.delete(tabId); refreshBadge(tabId); }, BADGE_REFRESH_DELAY_MS));
}

function onStorageChanged(changes, area) {
  if (area === "local" && changes[SETTINGS_KEY]) {
    // Protection or a feature switch changed: old scores and counts must not stay on the icon.
    setDefaultFish({ enabled: true, ...changes[SETTINGS_KEY].newValue });
    refreshAllBadges();
  }
  if (area === "session") {
    for (const key of Object.keys(changes)) {
      if (key.startsWith(TRACKER_PREFIX)) refreshSoon(Number(key.slice(TRACKER_PREFIX.length)));
    }
  }
}

// Called synchronously by src/background.js, so the listeners are registered on every wake-up.
export function init() {
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorageChanged);
  // Chrome resets a tab's badge when it navigates, and David's module only writes it when it records
  // a new tracker, so a reload of the same page would lose the count. Re-apply when loading finishes.
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => { if (changeInfo.status === "complete") refreshSoon(tabId); });
  getSettings().then(setDefaultFish);
}

function onMessage(msg, sender, sendResponse) {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => {
      log("ERROR", { type: msg.type, error: err.message });
      sendResponse({ ok: false, error: err.message, notSignedIn: err instanceof NotSignedInError });
    });
  return true; // keep the channel open for the async response
}

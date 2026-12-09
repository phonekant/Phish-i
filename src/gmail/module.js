// Gmail module (Eddy): sign-in, Gmail API retrieval, email analysis, and the toolbar badge.
// Loaded by the service-worker entry src/background.js, which calls init().

import { signIn, signOut, isSignedIn, NotSignedInError } from "./auth.js";
import { getMessage, getLatestMessageIdInThread, countMessagesFrom } from "./api.js";
import { parseMessage } from "./parse.js";
import { scoreEmail } from "../scoring/score.js";
import { runClassifier } from "../classifier/client.js";
import { levelOf } from "../scoring/levels.js";
import { senderMax } from "../scoring/sender.js";
import { getSettings, SETTINGS_KEY } from "../settings.js";
import { DEV_SCORE_OVERRIDE } from "../config.js";
import { EMAIL_BY_TAB_KEY, RECENT_KEY, fishIcon, refreshBadge, refreshAllBadges } from "./badge.js";

// Small in-memory cache so re-opening the same email doesn't re-hit the API. Only results the
// model produced are kept: a rules-only result is checked again (with the model) when reopened.
const cache = new Map();
const MAX_RECENT = 10; // RECENT_KEY / EMAIL_BY_TAB_KEY: see badge.js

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
    requestedId: messageId, messageId: raw.id, threadId: raw.threadId, resolvedFromThread,
    from: email.from, subject: email.subject,
    parsed: { auth: email.auth, links: email.links.length, attachments: email.attachments.length, replyTo: email.replyTo?.address ?? null },
    ...scored,
    classifier,
    classifierError,
    heuristicScore: heuristic.score,
    risk: { ...riskOf(classifier, scored, senderMax(email, scored.reasons, prior), email), domain: email.from.domain },
  };
  if (classifier) {
    cache.set(messageId, result);
    if (cache.size > 200) cache.delete(cache.keys().next().value);
  }
  await saveRecent(result);
  return result;
}

// The popup and the badge show one score. The classifier score is the main verdict.
// The rule score is used only when the classifier is unavailable.
function riskOf(classifier, scored, max, email) {
  // DEV ONLY: forces a score so the levels can be demonstrated. Off (null) by default; the tests
  // and scripts/package_extension.py refuse anything else. See src/config.js.
  if (DEV_SCORE_OVERRIDE !== null) {
    return { score: DEV_SCORE_OVERRIDE, level: levelOf(DEV_SCORE_OVERRIDE).name, source: "model", devOverride: true };
  }
  if (!classifier) {
    const score = Math.max(1, scored.score);
    return { score, level: levelOf(score).name, source: "rules" };
  }
  // modelScore keeps the model's own score; score is what the popup, badge and banner show.
  // max: see src/scoring/sender.js (null = no maximum).
  const capped = max !== null && classifier.score > max;
  const baseScore = capped ? max : classifier.score;
  // Gmail's spam label is strong independent evidence; apply its fixed bonus
  // after the confirmed-sender maximum so that maximum cannot suppress it.
  const score = email.labelIds.includes("SPAM")
    ? Math.min(100, baseScore + 50)
    : baseScore;
  return { score, modelScore: classifier.score, capped, level: levelOf(score).name, source: "model" };
}

// Keeps the last few results in session storage (cleared when Chrome closes).
// This is the contract between detection and UI: any future popup can render from it.
async function saveRecent(result) {
  const { [RECENT_KEY]: recent = [] } = await chrome.storage.session.get(RECENT_KEY);
  const entry = { ...result, subject: result.subject.slice(0, 80), analyzedAt: Date.now() };
  const next = [entry, ...recent.filter((r) => r.messageId !== result.messageId)].slice(0, MAX_RECENT);
  await chrome.storage.session.set({ [RECENT_KEY]: next });
}

// ---------------- The email open in each Gmail tab ----------------
// The content script (src/content/active-email.js) reports which email is open and its state. The
// worker keeps one entry per tab in EMAIL_BY_TAB_KEY; the badge and the popup read only that.
//
// Late results must never bring back an old score:
//   - the content script ignores scan replies for an email that is no longer open;
//   - reports from one page are applied in order (pageId + seq), one at a time;
//   - every settings change bumps an epoch; a scan that ran across a change is answered
//     { stale: true }, and a result reported with an old epoch is dropped.
const EPOCH_KEY = "phishiSettingsEpoch";
let queue = Promise.resolve();
// Runs updates of EMAIL_BY_TAB_KEY / EPOCH_KEY one at a time (they are read-modify-write).
function serial(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function getEpoch() {
  const { [EPOCH_KEY]: epoch = 0 } = await chrome.storage.session.get(EPOCH_KEY);
  return epoch;
}

async function editTabs(change) {
  const { [EMAIL_BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(EMAIL_BY_TAB_KEY);
  const next = change({ ...byTab });
  if (next) await chrome.storage.session.set({ [EMAIL_BY_TAB_KEY]: next });
}

const forgetTab = (tabId) => serial(() => editTabs((byTab) => {
  if (!(tabId in byTab)) return null;
  delete byTab[tabId];
  return byTab;
}));

async function resultFor(requestedId) {
  const { [RECENT_KEY]: recent = [] } = await chrome.storage.session.get(RECENT_KEY);
  return recent.find((r) => r.requestedId === requestedId) ?? null;
}

const STATES = new Set(["none", "pending", "result", "unavailable", "signedOut", "off", "error"]);

// Tabs closed since the worker started. A report that arrives after its tab closed is dropped,
// so it can't put back the state that forgetTab removed.
const closedTabs = new Set();

async function setTabEmail(tabId, { pageId, seq, state, messageId = null, epoch }) {
  if (typeof tabId !== "number" || !STATES.has(state)) return { applied: false };
  let stored = null;
  const applied = await serial(async () => {
    if (closedTabs.has(tabId)) return false;
    const { [EMAIL_BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(EMAIL_BY_TAB_KEY);
    const prev = byTab[tabId];
    if (prev && prev.pageId === pageId && seq <= prev.seq) return false; // older report from the same page

    const settings = await getSettings();
    const entry = { pageId, seq, state, messageId };
    if (!settings.enabled || !settings.email) entry.state = "off";
    else if (state === "result" || state === "unavailable") {
      if (epoch !== (await getEpoch())) return false; // checked before the settings last changed
      const result = await resultFor(messageId);
      if (!result) return false;
      entry.state = result.risk.source === "model" ? "result" : "unavailable"; // the worker's own record decides
      entry.result = result;
    }
    if (closedTabs.has(tabId)) return false; // closed while this ran
    await chrome.storage.session.set({ [EMAIL_BY_TAB_KEY]: { ...byTab, [tabId]: entry } });
    stored = entry;
    return true;
  });
  if (applied) await refreshBadge(tabId);
  // The content script shows the banner only for the state stored here (see gmail-content.js).
  return applied ? { applied, state: stored.state, messageId: stored.messageId } : { applied };
}

// Protection, the email switch or sign-in changed: drop every tab's email state (the content
// scripts check the open email again) and the cached results, so nothing old is restored.
function onEmailSettingsChanged() {
  cache.clear();
  return serial(async () => {
    await chrome.storage.session.set({ [EPOCH_KEY]: (await getEpoch()) + 1 });
    await chrome.storage.session.remove(EMAIL_BY_TAB_KEY);
  });
}

const handlers = {
  "phishi:signIn": async () => { await signIn(); return { signedIn: true }; },
  "phishi:signOut": async () => {
    await signOut();
    await onEmailSettingsChanged();
    await chrome.storage.session.remove(RECENT_KEY);
    await refreshAllBadges(); // no email scores on the icon after sign-out
    return { signedIn: false };
  },
  "phishi:status": async () => ({ signedIn: await isSignedIn() }),
  // Checks one email. The badge is not set here: the content script reports the result with
  // phishi:activeEmail only if that email is still open.
  "phishi:analyzeEmail": async ({ messageId }, sender) => {
    log("1. content script opened email", { messageId, tabId: sender.tab?.id });
    const enabled = (s) => s.enabled && s.email;
    const epoch = await getEpoch();
    if (!enabled(await getSettings())) return { off: true };
    const result = await analyzeEmail(messageId);
    if (!enabled(await getSettings())) return { off: true };
    if ((await getEpoch()) !== epoch) return { stale: true };
    return { ...result, epoch };
  },
  "phishi:activeEmail": (msg, sender) => setTabEmail(sender.tab?.id, msg),
};

// The default fish (tabs without their own icon) sleeps only when protection is off.
function setDefaultFish(settings) {
  return chrome.action.setIcon({ path: fishIcon(settings.enabled ? "happy" : "asleep") }).catch(() => {});
}

// Re-apply the shared badge rule after a page finishes loading (Chrome resets a tab's badge on navigation).
const BADGE_REFRESH_DELAY_MS = 150;
const pendingRefresh = new Map();
function refreshSoon(tabId) {
  clearTimeout(pendingRefresh.get(tabId));
  pendingRefresh.set(tabId, setTimeout(() => { pendingRefresh.delete(tabId); refreshBadge(tabId); }, BADGE_REFRESH_DELAY_MS));
}

function onStorageChanged(changes, area) {
  if (area === "local" && changes[SETTINGS_KEY]) {
    // Protection or a feature switch changed: old scores and counts must not stay on the icon.
    const before = { enabled: true, email: true, ...changes[SETTINGS_KEY].oldValue };
    const after = { enabled: true, email: true, ...changes[SETTINGS_KEY].newValue };
    setDefaultFish(after);
    const emailChanged = before.enabled !== after.enabled || before.email !== after.email;
    (emailChanged ? onEmailSettingsChanged() : Promise.resolve()).then(refreshAllBadges);
  }
}

// Called synchronously by src/background.js, so the listeners are registered on every wake-up.
export function init() {
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorageChanged);
  // Chrome resets a tab's badge when it navigates. Re-apply the shared rule when loading finishes.
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => { if (changeInfo.status === "complete") refreshSoon(tabId); });
  // A closed tab, or a tab that loads a new page, no longer has that email open.
  chrome.tabs.onRemoved.addListener((tabId) => {
    closedTabs.add(tabId);
    clearTimeout(pendingRefresh.get(tabId)); // no toolbar refresh for a closed tab
    pendingRefresh.delete(tabId);
    forgetTab(tabId);
  });
  chrome.webNavigation.onCommitted.addListener(({ tabId, frameId }) => { if (frameId === 0) forgetTab(tabId).then(() => refreshBadge(tabId)); });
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

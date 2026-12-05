import { signIn, signOut, isSignedIn, NotSignedInError } from "./gmail/auth.js";
import { getMessage, getLatestMessageIdInThread, countMessagesFrom } from "./gmail/api.js";
import { parseMessage } from "./gmail/parse.js";
import { scoreEmail } from "./scoring/score.js";
import { runClassifier } from "./classifier/client.js";
import { levelOf } from "./scoring/levels.js";
import { getSettings, SETTINGS_KEY } from "./settings.js";

// Small in-memory cache so re-opening the same email doesn't re-hit the API.
const cache = new Map();
const RECENT_KEY = "phishiRecent"; // chrome.storage.session: what the popup displays
const MAX_RECENT = 10;
const BY_TAB_KEY = "phishiByTab"; // chrome.storage.session: { [tabId]: messageId } of the last email opened in each tab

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

// Score on the toolbar icon for the Gmail tab, so there's a visible signal without opening anything.
// The badge uses the same score and level colours as the popup.
function setBadge(tabId, result) {
  if (tabId == null) return;
  chrome.action.setBadgeText({ tabId, text: String(result.risk.score) });
  chrome.action.setBadgeBackgroundColor({ tabId, color: levelOf(result.risk.score).badge });
  chrome.action.setIcon({ tabId, path: fishIcon(levelOf(result.risk.score).mood) });
}

// The toolbar fish shows the level of the open email: happy, wary or alarmed. It sleeps when protection is off.
function fishIcon(mood) {
  return Object.fromEntries([16, 32, 48, 128].map((size) => [size, `/src/icons/fish-${mood}-${size}.png`]));
}

function isOn(settings) {
  return settings.enabled !== false && settings.email !== false;
}

getSettings().then((settings) => chrome.action.setIcon({ path: fishIcon(isOn(settings) ? "happy" : "asleep") }));

// The popup shows the email that was opened last in the current tab.
async function rememberTab(tabId, messageId) {
  if (tabId == null) return;
  const { [BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(BY_TAB_KEY);
  await chrome.storage.session.set({ [BY_TAB_KEY]: { ...byTab, [tabId]: messageId } });
}

// When the user turns protection or the email check off or on, old scores must not stay on the icon.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes[SETTINGS_KEY]) return;
  const on = isOn(changes[SETTINGS_KEY].newValue ?? {});
  if (on === isOn(changes[SETTINGS_KEY].oldValue ?? {})) return;
  const path = fishIcon(on ? "happy" : "asleep");
  chrome.action.setIcon({ path });
  const { [BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(BY_TAB_KEY);
  for (const tabId of Object.keys(byTab).map(Number)) {
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
    chrome.action.setIcon({ tabId, path }).catch(() => {});
  }
});

const handlers = {
  "phishi:signIn": async () => { await signIn(); return { signedIn: true }; },
  "phishi:signOut": async () => {
    await signOut();
    cache.clear();
    await chrome.storage.session.remove(RECENT_KEY);
    return { signedIn: false };
  },
  "phishi:status": async () => ({ signedIn: await isSignedIn() }),
  "phishi:analyzeEmail": async ({ messageId, idSource }, sender) => {
    log("1. content script detected email", { messageId, idSource, tabId: sender.tab?.id });
    const settings = await getSettings();
    if (!settings.enabled || !settings.email) return { off: true };
    const result = await analyzeEmail(messageId);
    setBadge(sender.tab?.id, result);
    await rememberTab(sender.tab?.id, result.messageId);
    return result;
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => {
      log("ERROR", { type: msg.type, error: err.message });
      sendResponse({ ok: false, error: err.message, notSignedIn: err instanceof NotSignedInError });
    });
  return true; // keep the channel open for the async response
});

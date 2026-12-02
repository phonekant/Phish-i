// Gmail module: sign-in, Gmail API retrieval and email analysis (Eddy).
import { signIn, signOut, isSignedIn, NotSignedInError } from "./auth.js";
import { getMessage, getLatestMessageIdInThread, countMessagesFrom } from "./api.js";
import { parseMessage } from "./parse.js";
import { buildAnalysis } from "../scoring/verdict.js";
import { runClassifier } from "../classifier/client.js";

// Small in-memory cache so re-opening the same email doesn't re-hit the API.
const cache = new Map();
const RECENT_KEY = "phishiRecent"; // chrome.storage.session: what the popup displays
const MAX_RECENT = 10;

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

  // Phone's classifier is the primary verdict. If it fails, say so; never substitute the rules.
  let classifier = null;
  let classifierError = null;
  try {
    const output = await runClassifier(email);
    // Keep only what the UI needs. The model's probability/odds are deliberately not stored or shown.
    classifier = { score: output.score, threshold: output.threshold, modelId: output.modelId };
  } catch (error) {
    classifierError = `The email model is unavailable (${error.message}). No model verdict was produced for this email.`;
    console.warn(
      "[Phish-i] Email model UNAVAILABLE: no model verdict for this email.",
      `Reason: ${error.message}.`,
      "If the classifier runtime is missing, run `npm ci` in classifier/releases/tiny-hashed-links-v1",
      "and check `node scripts/check-imports.mjs`. The offscreen document's console has details."
    );
  }
  const analysis = buildAnalysis(email, { priorMessagesFromSender: prior, classifier, classifierError });
  log("4. scored", {
    modelAvailable: analysis.model.available, modelScore: analysis.model.score ?? null,
    modelWarning: analysis.model.warning ?? null, rulesScore: analysis.rules.score,
    rulesSignals: analysis.rules.reasons.map((r) => r.id),
  });

  const result = {
    messageId: raw.id, threadId: raw.threadId, resolvedFromThread,
    from: email.from, subject: email.subject,
    parsed: { auth: email.auth, links: email.links.length, attachments: email.attachments.length, replyTo: email.replyTo?.address ?? null },
    model: analysis.model,             // primary verdict (Phone's classifier)
    classifierError: analysis.classifierError,
    rules: analysis.rules,             // Eddy's rule-based score, for comparison only
  };
  // Don't cache a result without a model verdict, so reopening the email retries the model.
  if (!result.model.available) { await saveRecent(result); return result; }
  cache.set(messageId, result);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  await saveRecent(result);
  return result;
}

// Keeps the last few results in session storage (cleared when Chrome closes).
// This is the contract between detection and UI: any future popup can render from it.
async function saveRecent(result) {
  const { [RECENT_KEY]: recent = [] } = await chrome.storage.session.get(RECENT_KEY);
  const entry = { ...result, subject: result.subject.slice(0, 80), analyzedAt: Date.now() };
  const next = [entry, ...recent.filter((r) => r.messageId !== result.messageId)].slice(0, MAX_RECENT);
  await chrome.storage.session.set({ [RECENT_KEY]: next });
}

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
    // No toolbar badge here: David's tracker count is the only badge. Results show in the popup.
    return analyzeEmail(messageId);
  },
};

// Called synchronously from the service-worker entry (src/background.js) so the listener is
// registered on every wake-up.
export function init() {
  chrome.runtime.onMessage.addListener(onMessage);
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

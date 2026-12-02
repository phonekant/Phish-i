#!/usr/bin/env node
// Smoke test for the combined service worker. Loads the real entry (src/background.js) under a
// stubbed `chrome` API and checks that:
//   1. all three modules load (a throw while importing any of them would stop the whole worker)
//   2. every listener registers at load time
//   3. each message type is answered by exactly one onMessage listener, and every listener
//      returns a falsy value (not `true`) for types it does not own
//   4. the tracker and domain modules no longer share chrome.storage.session keys
//   5. the tracker module still finds its entity map at the new path
// No network, Gmail or model access.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const listeners = {};
const event = (name) => ({
  addListener: (fn) => (listeners[name] ??= []).push(fn),
  removeListener() {},
  hasListener: () => false,
});
const session = new Map();
const storageArea = {
  async get(key) {
    if (key == null) return Object.fromEntries(session);
    const keys = Array.isArray(key) ? key : typeof key === "string" ? [key] : Object.keys(key);
    return Object.fromEntries(keys.filter((k) => session.has(k)).map((k) => [k, session.get(k)]));
  },
  async set(obj) { for (const [k, v] of Object.entries(obj)) session.set(k, v); },
  async remove(key) { for (const k of [].concat(key)) session.delete(k); },
};

const fetched = [];
// A synthetic Gmail message (no real account is used).
const b64url = (t) => Buffer.from(t).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const gmailMessage = {
  id: "m1", threadId: "t1", labelIds: ["INBOX"],
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "From", value: "PayPal Security <alerts@paypa1-secure.com>" },
      { name: "Subject", value: "Urgent: verify your account" },
      { name: "Authentication-Results", value: "mx.google.com; spf=fail; dkim=none; dmarc=fail" },
    ],
    body: { data: b64url("Dear customer, verify your account password immediately.") },
  },
};
globalThis.fetch = async (url) => {
  fetched.push(url);
  if (String(url).startsWith("https://gmail.googleapis.com/")) {
    const data = String(url).includes("/messages/") ? gmailMessage : { messages: [] };
    return { ok: true, status: 200, json: async () => data, text: async () => "" };
  }
  const path = join(ROOT, String(url).replace("chrome-extension://test/", ""));
  try {
    const body = readFileSync(path, "utf8");
    return { ok: true, json: async () => JSON.parse(body) };
  } catch {
    throw new TypeError("Failed to fetch"); // what Chrome does for a missing packaged file
  }
};

let classifierReply = async () => ({ ok: true, data: { score: 72, threshold: 65, warning: true, probability: 0.72, odds: 0.9, modelId: "tiny-hashed-links-v1" } });
const activeTab = { id: 7, url: "https://news.example.com/story", active: true };
globalThis.chrome = {
  runtime: {
    id: "test",
    onMessage: event("runtime.onMessage"),
    getURL: (p) => `chrome-extension://test/${p}`,
    // The offscreen classifier's reply; switched per check below.
    sendMessage: async (msg) => (msg?.type === "phishi:classifyLocal" ? classifierReply() : undefined),
    getContexts: async () => [],
  },
  storage: { session: storageArea, local: storageArea, onChanged: event("storage.onChanged") },
  webNavigation: { onCommitted: event("webNavigation.onCommitted") },
  webRequest: { onBeforeRequest: event("webRequest.onBeforeRequest") },
  tabs: {
    onRemoved: event("tabs.onRemoved"),
    onUpdated: event("tabs.onUpdated"),
    query: async () => [activeTab],
    get: async (id) => ({ ...activeTab, id }),
  },
  declarativeNetRequest: {
    getDynamicRules: async () => [],
    getEnabledRulesets: async () => ["tracker_ruleset"],
    updateDynamicRules: async () => {},
    updateEnabledRulesets: async () => {},
  },
  action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
  identity: { getAuthToken: async () => ({ token: "test-token" }), removeCachedAuthToken: async () => {}, clearAllCachedAuthTokens: async () => {} },
  offscreen: { createDocument: async () => {} },
};

const originalError = console.error;
const errors = [];
console.error = (...args) => { errors.push(args.join(" ")); };
console.log = () => {};
console.info = () => {};

await import(pathToFileURL(join(ROOT, "src/background.js")).href);
await new Promise((r) => setTimeout(r, 50)); // let the entity map load

console.error = originalError;
let failures = 0;
const check = (name, fn) => {
  try { fn(); console.log = console.info = () => {}; process.stdout.write(`ok   ${name}\n`); }
  catch (e) { failures++; process.stdout.write(`FAIL ${name}\n     ${e.message}\n`); }
};

check("no errors while loading the service worker", () => assert.deepEqual(errors, []));
check("listeners registered at load time", () => {
  assert.equal(listeners["runtime.onMessage"]?.length, 3, "one onMessage listener per module");
  for (const name of ["webNavigation.onCommitted", "tabs.onRemoved", "tabs.onUpdated", "webRequest.onBeforeRequest"]) {
    assert.ok(listeners[name]?.length >= 1, `${name} registered`);
  }
});
check("tracker entity map loaded from trackers/data/entity_map.json", () =>
  assert.ok(fetched.includes("chrome-extension://test/trackers/data/entity_map.json")));

// Message ownership: each type must be claimed (return true) by exactly one listener.
const owners = {};
for (const type of ["phishi:signIn", "phishi:signOut", "phishi:status", "phishi:analyzeEmail",
  "GET_ACTIVE_TAB_RESULT", "GET_TAB_TRACKERS", "TOGGLE_BLOCKING", "TOGGLE_SITE_PAUSE",
  "TRACKERS_UPDATED", "phishi:classifyLocal", "SOMETHING_ELSE"]) {
  const msg = { type, tabId: 7, enabled: true, hostname: "news.example.com", paused: false, messageId: "x" };
  owners[type] = listeners["runtime.onMessage"].map((fn) => fn(msg, { id: "test", tab: { id: 7 } }, () => {}) === true);
}
await new Promise((r) => setTimeout(r, 50));
const count = (type) => owners[type].filter(Boolean).length;
check("each request type answered by exactly one listener", () => {
  for (const t of ["phishi:signIn", "phishi:signOut", "phishi:status", "phishi:analyzeEmail",
    "GET_ACTIVE_TAB_RESULT", "GET_TAB_TRACKERS", "TOGGLE_BLOCKING", "TOGGLE_SITE_PAUSE"]) assert.equal(count(t), 1, t);
});
check("unhandled types (broadcasts, offscreen, unknown) are not claimed", () => {
  for (const t of ["TRACKERS_UPDATED", "phishi:classifyLocal", "SOMETHING_ELSE"]) assert.equal(count(t), 0, t);
});

// Storage keys: a navigation clears the tracker list but must not delete the domain result.
session.clear();
await listeners["webNavigation.onCommitted"][0]({ frameId: 0, tabId: 7, url: "https://news.example.com/" });
await listeners["webRequest.onBeforeRequest"][0]({
  tabId: 7, url: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", initiator: "https://news.example.com",
});
check("domain result stored under tab_<id>, trackers under trackers_tab_<id>", () => {
  assert.equal(session.get("tab_7")?.status, "complete");
  assert.ok(Array.isArray(session.get("trackers_tab_7")), "tracker list stored");
});
for (const fn of listeners["tabs.onUpdated"]) fn(7, { status: "loading", url: "https://news.example.com/next" });
await new Promise((r) => setTimeout(r, 10));
check("tracker cleanup on navigation leaves the domain result alone", () => {
  assert.ok(session.has("tab_7"), "tab_7 (domain) still present");
  assert.ok(!session.has("trackers_tab_7"), "trackers_tab_7 cleared");
});

// Email analysis through the real Gmail module: model available, then unavailable.
const gmailListener = listeners["runtime.onMessage"].find((fn) =>
  fn({ type: "phishi:status" }, { id: "test" }, () => {}) === true);
const ask = (msg) => new Promise((res) => gmailListener(msg, { id: "test", tab: { id: 3 } }, res));

const warnings = []; // everything the worker logs during email analysis
console.info = console.warn = (...a) => warnings.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
let reply = await ask({ type: "phishi:analyzeEmail", messageId: "m1", idSource: "test" });
check("email verdict comes from the model (score >= 65 -> warning), rules kept separately", () => {
  assert.equal(reply.ok, true, reply.error);
  const r = reply.data;
  assert.deepEqual({ ...r.model }, { available: true, score: 72, threshold: 65, warning: true,
    modelId: "tiny-hashed-links-v1", label: "Phishing warning from the model" });
  assert.equal(r.classifierError, null);
  assert.ok(Number.isInteger(r.rules.score) && r.rules.score > 0, "rules score present");
  assert.ok(!("score" in r) && !("level" in r), "no top-level combined score");
  assert.ok(!JSON.stringify(r).includes("probability"), "probability not stored");
});
check("result saved to phishiRecent for the popup", () =>
  assert.equal(session.get("phishiRecent")?.[0]?.messageId, "m1"));

classifierReply = async () => { throw new Error("Could not establish connection. Receiving end does not exist."); };
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m2", idSource: "test" });
check("model unavailable: explicit message, no substitute verdict, reason logged", () => {
  assert.equal(reply.ok, true, reply.error);
  assert.equal(reply.data.model.available, false);
  assert.equal(reply.data.model.warning, undefined);
  assert.match(reply.data.classifierError, /unavailable/);
  assert.ok(Number.isInteger(reply.data.rules.score), "rules comparison still present");
  assert.ok(warnings.some((w) => w.includes("UNAVAILABLE") && w.includes("Receiving end does not exist")));
});
check("logs never include the email body, subject or the OAuth token", () => {
  const all = warnings.join("\n");
  assert.ok(all.includes("4. scored"), "stage logs were captured");
  for (const secret of ["Dear customer", "verify your account", "test-token"]) assert.ok(!all.includes(secret), secret);
});

console.log = (...a) => process.stdout.write(a.join(" ") + "\n");
console.log(failures ? `\n${failures} check(s) failed` : "\nAll service-worker smoke checks passed.");
process.exit(failures ? 1 : 0);

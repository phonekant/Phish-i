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
globalThis.fetch = async (url) => {
  fetched.push(url);
  const path = join(ROOT, String(url).replace("chrome-extension://test/", ""));
  try {
    const body = readFileSync(path, "utf8");
    return { ok: true, json: async () => JSON.parse(body) };
  } catch {
    throw new TypeError("Failed to fetch"); // what Chrome does for a missing packaged file
  }
};

const activeTab = { id: 7, url: "https://news.example.com/story", active: true };
globalThis.chrome = {
  runtime: {
    id: "test",
    onMessage: event("runtime.onMessage"),
    getURL: (p) => `chrome-extension://test/${p}`,
    sendMessage: async () => undefined,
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
  identity: { getAuthToken: async () => ({}), removeCachedAuthToken: async () => {}, clearAllCachedAuthTokens: async () => {} },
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

console.log = (...a) => process.stdout.write(a.join(" ") + "\n");
console.log(failures ? `\n${failures} check(s) failed` : "\nAll service-worker smoke checks passed.");
process.exit(failures ? 1 : 0);

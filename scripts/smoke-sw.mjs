#!/usr/bin/env node
// Smoke test for the combined service worker. Loads the real entry (src/background.js) under a
// mocked chrome API (tests/chrome-mock.mjs: storage.set fires onChanged like Chrome) and checks:
//   - all three modules load and register their listeners
//   - each message type has exactly one owner; unknown types and broadcasts are not claimed
//   - storage keys: domain results (tab_<id>) and trackers (trackers_tab_<id>) don't collide
//   - protection off: a tracker request and a navigation store nothing
//   - email analysis end to end with a synthetic Gmail message (model available / unavailable)
//   - a tracker found on the Gmail tab doesn't replace the email badge
// No network, Gmail account or model is used.
//
// Usage: node scripts/smoke-sw.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installChromeMock } from "../tests/chrome-mock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mock = installChromeMock();
const { listeners } = mock;
const ev = (name) => ({ addListener: (fn) => (listeners[name] ??= []).push(fn), hasListeners: () => !!listeners[name]?.length });

// ---- APIs the mock doesn't cover ----
const GMAIL_TAB = 3, NEWS_TAB = 7;
mock.tabs.set(GMAIL_TAB, { id: GMAIL_TAB, url: "https://mail.google.com/mail/u/0/#inbox", active: false });
mock.tabs.set(NEWS_TAB, { id: NEWS_TAB, url: "https://news.example.com/story", active: true });
chrome.tabs.query = async (q = {}) => [...mock.tabs.values()].filter((t) => !q.active || t.active);
chrome.webNavigation = { onCommitted: ev("webNavigation.onCommitted") };
chrome.webRequest = { onBeforeRequest: ev("webRequest.onBeforeRequest") };
const rulesets = new Set(["tracker_ruleset"]);
chrome.declarativeNetRequest = {
  getDynamicRules: async () => [], updateDynamicRules: async () => {},
  getEnabledRulesets: async () => [...rulesets],
  updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
    enableRulesetIds.forEach((id) => rulesets.add(id)); disableRulesetIds.forEach((id) => rulesets.delete(id));
  },
};
chrome.identity = { getAuthToken: async () => ({ token: "test-token" }), removeCachedAuthToken: async () => {}, clearAllCachedAuthTokens: async () => {} };
chrome.offscreen = { createDocument: async () => {} };
let classifierReply = async () => ({ ok: true, data: { score: 72, threshold: 65, warning: true, probability: 0.72, odds: 0.9, modelId: "tiny-hashed-links-v1" } });
chrome.runtime.sendMessage = async (msg) => (msg?.type === "phishi:classifyLocal" ? classifierReply() : undefined);

// A synthetic Gmail message (no real account is used).
const b64url = (t) => Buffer.from(t).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const gmailMessage = (id) => ({
  id, threadId: `t-${id}`, labelIds: ["INBOX"],
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "From", value: "PayPal Security <alerts@paypa1-secure.com>" },
      { name: "Subject", value: "Urgent: verify your account" },
      { name: "Authentication-Results", value: "mx.google.com; spf=fail; dkim=none; dmarc=fail" },
    ],
    body: { data: b64url("Dear customer, verify your account password immediately.") },
  },
});
const fetched = [];
globalThis.fetch = async (url) => {
  url = String(url);
  fetched.push(url);
  if (url.startsWith("https://gmail.googleapis.com/")) {
    const id = url.match(/\/messages\/([^?]+)/)?.[1];
    const data = id ? gmailMessage(decodeURIComponent(id)) : { messages: [] };
    return { ok: true, status: 200, json: async () => data, text: async () => "" };
  }
  try {
    const body = readFileSync(join(ROOT, url.replace("chrome-extension://test/", "")), "utf8");
    return { ok: true, json: async () => JSON.parse(body) };
  } catch {
    throw new TypeError("Failed to fetch"); // what Chrome does for a missing packaged file
  }
};

// Capture everything the worker logs.
const logs = [];
const errors = [];
const keep = (arr) => (...a) => arr.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
console.info = console.warn = console.log = console.debug = keep(logs);
console.error = keep(errors);

await import(pathToFileURL(join(ROOT, "src/background.js")).href);
await sleep(50);

let failures = 0;
const out = (line) => process.stdout.write(line + "\n");
async function check(name, fn) {
  try { await fn(); out(`ok   ${name}`); } catch (e) { failures++; out(`FAIL ${name}\n     ${e.message}`); }
}

await check("no errors while loading the service worker", () => assert.deepEqual(errors, []));
await check("listeners registered at load time (Gmail, domains, trackers)", () => {
  assert.equal(listeners["runtime.onMessage"]?.length, 3, "one onMessage listener per module");
  for (const name of ["webNavigation.onCommitted", "tabs.onRemoved", "tabs.onUpdated", "webRequest.onBeforeRequest", "storage.onChanged"]) {
    assert.ok(listeners[name]?.length >= 1, `${name} registered`);
  }
});
await check("tracker entity map loaded from trackers/data/entity_map.json", () =>
  assert.ok(fetched.includes("chrome-extension://test/trackers/data/entity_map.json")));

// ---- Message ownership ----
const OWNED = ["phishi:signIn", "phishi:signOut", "phishi:status", "phishi:analyzeEmail",
  "GET_ACTIVE_TAB_RESULT", "GET_TAB_TRACKERS", "TOGGLE_BLOCKING", "TOGGLE_SITE_PAUSE"];
const NOT_OWNED = ["TRACKERS_UPDATED", "phishi:classifyLocal", "SOMETHING_ELSE"];
const claims = (type) => listeners["runtime.onMessage"].filter((fn) =>
  fn({ type, tabId: NEWS_TAB, enabled: true, hostname: "news.example.com", paused: false, messageId: "probe" },
    { id: "test", tab: { id: 99 } }, () => {}) === true).length;
const ownership = Object.fromEntries([...OWNED, ...NOT_OWNED].map((t) => [t, claims(t)]));
await sleep(100);
await check("each request type has exactly one owner", () => { for (const t of OWNED) assert.equal(ownership[t], 1, t); });
await check("broadcasts, offscreen requests and unknown types are not claimed", () => { for (const t of NOT_OWNED) assert.equal(ownership[t], 0, t); });

// ---- Storage keys ----
const session = chrome.storage.session.data;
const settings = (s) => chrome.storage.local.set({ phishiSettings: { enabled: true, email: true, website: true, trackers: true, ...s } });
const navigate = (tabId, url) => listeners["webNavigation.onCommitted"][0]({ frameId: 0, tabId, url });
const trackerRequest = (tabId, initiator) => listeners["webRequest.onBeforeRequest"][0]({
  tabId, url: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", initiator });

await settings({});
await navigate(NEWS_TAB, "https://news.example.com/");
await trackerRequest(NEWS_TAB, "https://news.example.com");
await check("domain result under tab_<id>, trackers under trackers_tab_<id>", () => {
  assert.equal(session.get(`tab_${NEWS_TAB}`)?.status, "complete");
  assert.equal(session.get(`trackers_tab_${NEWS_TAB}`)?.length, 1);
});
await sleep(250);
await check("news tab badge: David's tracker count with the happy fish", () => {
  assert.equal(mock.badge[NEWS_TAB]?.text, "1");
  assert.equal(mock.mood(NEWS_TAB), "happy");
});
for (const fn of listeners["tabs.onUpdated"]) fn(NEWS_TAB, { status: "loading", url: "https://news.example.com/next" });
await sleep(20);
await check("tracker cleanup on navigation leaves the domain result alone", () => {
  assert.ok(session.has(`tab_${NEWS_TAB}`));
  assert.ok(!session.has(`trackers_tab_${NEWS_TAB}`));
});

// ---- Protection off stops the features (guards in David's and Caroline's listeners) ----
session.clear();
await settings({ enabled: false });
await navigate(NEWS_TAB, "https://news.example.com/");
await trackerRequest(NEWS_TAB, "https://news.example.com");
await check("protection off: a navigation and a tracker request store nothing", () => assert.deepEqual([...session.keys()], []));
await settings({ enabled: true, trackers: false, website: false });
await navigate(NEWS_TAB, "https://news.example.com/");
await trackerRequest(NEWS_TAB, "https://news.example.com");
await check("feature switches off (trackers, website): nothing stored", () => assert.deepEqual([...session.keys()], []));
await settings({});

// ---- Email analysis through the real Gmail module ----
const gmailListener = listeners["runtime.onMessage"].find((fn) => fn({ type: "phishi:status" }, { id: "test" }, () => {}) === true);
const ask = (msg, tabId = GMAIL_TAB) => new Promise((res) => gmailListener(msg, { id: "test", tab: { id: tabId } }, res));
logs.length = 0;
let reply = await ask({ type: "phishi:analyzeEmail", messageId: "m1", idSource: "test" });
await check("email result: model score is the risk (72 -> danger, source model)", () => {
  assert.equal(reply.ok, true, reply.error);
  assert.deepEqual(reply.data.risk, { score: 72, level: "danger", source: "model" });
  assert.equal(session.get("phishiRecent")?.[0]?.messageId, "m1");
});
await check("Gmail tab badge: the email's score and alarmed fish", () => {
  assert.equal(mock.badge[GMAIL_TAB]?.text, "72");
  assert.equal(mock.mood(GMAIL_TAB), "alarmed");
});

await trackerRequest(GMAIL_TAB, "https://mail.google.com");
await check("David's module records a tracker on the Gmail tab and overwrites the badge with his count", () => {
  assert.equal(session.get(`trackers_tab_${GMAIL_TAB}`)?.length, 1);
  assert.equal(mock.badge[GMAIL_TAB]?.text, "1");
});
await sleep(250);
await check("...and the email badge is re-applied over it", () => {
  assert.equal(mock.badge[GMAIL_TAB]?.text, "72");
  assert.equal(mock.mood(GMAIL_TAB), "alarmed");
});

classifierReply = async () => { throw new Error("Could not establish connection. Receiving end does not exist."); };
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m2", idSource: "test" });
await check("model unavailable: rules-only result (source rules)", () => {
  assert.equal(reply.ok, true, reply.error);
  assert.equal(reply.data.risk.source, "rules");
});

await check("logs never include the email body, subject or the OAuth token", () => {
  const all = logs.join("\n");
  assert.ok(all.includes("4. scored"), "stage logs were captured");
  for (const secret of ["Dear customer", "verify your account", "test-token"]) assert.ok(!all.includes(secret), secret);
});

await settings({ enabled: false });
await sleep(50);
await check("protection off: every tab's badge cleared and the fish asleep", () => {
  for (const tabId of [GMAIL_TAB, NEWS_TAB]) {
    assert.equal(mock.badge[tabId]?.text, "", `tab ${tabId}`);
    assert.equal(mock.mood(tabId), "asleep", `tab ${tabId}`);
  }
});
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m3", idSource: "test" });
await check("protection off: no scan (analyze returns off, Gmail API not called)", () => {
  assert.deepEqual(reply.data, { off: true });
  assert.ok(!fetched.some((u) => u.includes("/messages/m3")));
});

out(failures ? `\n${failures} check(s) failed` : "\nAll service-worker smoke checks passed.");
process.exit(failures ? 1 : 0);

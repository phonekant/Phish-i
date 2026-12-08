#!/usr/bin/env node
// Smoke test for the combined service worker. Loads the real entry (src/background.js) under a
// mocked chrome API (tests/chrome-mock.mjs: storage.set fires onChanged like Chrome) and checks:
//   - all three modules load and register their listeners
//   - each message type has exactly one owner; unknown types and broadcasts are not claimed
//   - Caroline's domain lookup: with DOMAIN_DETECTION_READY turned off (in this test) a navigation makes
//     no Tranco request and stores nothing; turned on again (through
//     tests/domain-ready-hooks.mjs), a Tranco fixture: an outage stores an error and leaves the
//     Gmail check working, and a successful lookup stores a result
//   - storage keys: domain results (tab_<id>) and trackers (trackers_tab_<id>) don't collide
//   - protection off: a tracker request and a navigation store nothing
//   - email analysis end to end with a synthetic Gmail message (model available / unavailable)
//   - the open email's state per tab (phishi:activeEmail): stored, shown on the badge, dropped when
//     stale, when protection goes off and when the tab closes
//   - a tracker found on the Gmail tab doesn't replace the email badge
// No network, Gmail account or model is used.
//
// Usage: node scripts/smoke-sw.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { register } from "node:module";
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
chrome.webNavigation = { onBeforeNavigate: ev("webNavigation.onBeforeNavigate"), onCommitted: ev("webNavigation.onCommitted") };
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
let classifierCalls = 0;
let classifierReply = async () => ({ ok: true, data: { score: 72, threshold: 65, warning: true, probability: 0.72, odds: 0.9, modelId: "tiny-hashed-links-v1" } });
chrome.runtime.sendMessage = async (msg) => (msg?.type === "phishi:classifyLocal" ? (classifierCalls++, classifierReply()) : undefined);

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
// Tranco fixture (no network): the metadata API returns a download URL, the download a tiny list.
const TRANCO_API = "https://tranco-list.eu/api/lists/date/latest?subdomains=true";
const TRANCO_DOWNLOAD = "https://tranco-list.eu/download/FIXTURE/full";
const TRANCO_LIST = ["1,google.com", "2,example.com", "3,news.example.com", "4,paypal.com"].join("\n");
// Down at the start: the worker loads the list when it starts, and the outage check below needs no list in memory.
let trancoUp = false;
const json = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });

const fetched = [];
globalThis.fetch = async (url) => {
  url = String(url);
  fetched.push(url);
  if (url.startsWith("https://tranco-list.eu/")) {
    if (!trancoUp) throw new TypeError("Failed to fetch"); // what Chrome reports when the host is unreachable
    if (url === TRANCO_API) return json({ list_id: "FIXTURE", available: true, failed: false, download: TRANCO_DOWNLOAD });
    if (url === TRANCO_DOWNLOAD) return { ok: true, status: 200, text: async () => TRANCO_LIST };
    return { ok: false, status: 404, text: async () => "" };
  }
  if (url.startsWith("https://gmail.googleapis.com/")) {
    const id = url.match(/\/messages\/([^?]+)/)?.[1];
    const data = id ? gmailMessage(decodeURIComponent(id)) : { messages: [] };
    return { ok: true, status: 200, json: async () => data, text: async () => "" };
  }
  try {
    const body = readFileSync(join(ROOT, url.replace("chrome-extension://test/", "")), "utf8");
    return { ok: true, json: async () => JSON.parse(body), text: async () => body };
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

// Serve src/config.js with a flippable DOMAIN_DETECTION_READY (starts false, as committed).
register("../tests/domain-ready-hooks.mjs", import.meta.url);
await import(pathToFileURL(join(ROOT, "src/background.js")).href);
await sleep(50);

let failures = 0;
const out = (line) => process.stdout.write(line + "\n");
async function check(name, fn) {
  try { await fn(); out(`ok   ${name}`); } catch (e) { failures++; out(`FAIL ${name}\n     ${e.message}`); }
}

await check("no errors while loading the service worker", () => assert.deepEqual(errors, []));
await check("listeners registered at load time (Gmail, domains, trackers)", () => {
  assert.equal(listeners["runtime.onMessage"]?.length, 4, "one onMessage listener per module");
  for (const name of ["webNavigation.onBeforeNavigate", "webNavigation.onCommitted", "tabs.onRemoved", "tabs.onUpdated", "webRequest.onBeforeRequest", "storage.onChanged"]) {
    assert.ok(listeners[name]?.length >= 1, `${name} registered`);
  }
});
await check("tracker entity map loaded from trackers/data/entity_map.json", () =>
  assert.ok(fetched.includes("chrome-extension://test/trackers/data/entity_map.json")));

// ---- Message ownership ----
const OWNED = ["phishi:signIn", "phishi:signOut", "phishi:status", "phishi:analyzeEmail", "phishi:activeEmail",
  "GET_ACTIVE_TAB_RESULT", "GET_TAB_TRACKERS", "TOGGLE_BLOCKING", "TOGGLE_SITE_PAUSE", "phishi:getWebsiteWarning"];
const NOT_OWNED = ["TRACKERS_UPDATED", "phishi:classifyLocal", "SOMETHING_ELSE"];
const claims = (type) => listeners["runtime.onMessage"].filter((fn) =>
  fn({ type, tabId: NEWS_TAB, enabled: true, hostname: "news.example.com", paused: false, messageId: "probe" },
    { id: "test", tab: { id: 99 } }, () => {}) === true).length;
const ownership = Object.fromEntries([...OWNED, ...NOT_OWNED].map((t) => [t, claims(t)]));
await sleep(100);
await check("each request type has exactly one owner", () => { for (const t of OWNED) assert.equal(ownership[t], 1, t); });
await check("broadcasts, offscreen requests and unknown types are not claimed", () => { for (const t of NOT_OWNED) assert.equal(ownership[t], 0, t); });

const session = chrome.storage.session.data;
const settings = (s) => chrome.storage.local.set({ phishiSettings: { enabled: true, email: true, website: true, trackers: true, ...s } });
const navigate = (tabId, url) => Promise.all(listeners["webNavigation.onCommitted"].map((fn) => fn({ frameId: 0, tabId, url })));

// ---- Domain lookup while the website check is "Coming soon" ----
// The flag is on in src/config.js, so turn it off here to test the "Coming soon" state.
globalThis.__phishiSetDomainDetectionReady(false);
await settings({});
fetched.length = 0;
await navigate(NEWS_TAB, "https://news.example.com/");
await check("DOMAIN_DETECTION_READY false: a navigation makes no Tranco request and stores no domain result", () => {
  assert.deepEqual(fetched.filter((u) => u.startsWith("https://tranco-list.eu/")), []);
  assert.ok(!session.has(`tab_${NEWS_TAB}`));
});

// ---- Flag on (test only): Tranco outage first (a successful list is kept in memory for 24 hours) ----
globalThis.__phishiSetDomainDetectionReady(true);
const domainErrors = errors.length;
trancoUp = false;
await navigate(NEWS_TAB, "https://news.example.com/");
await check("Tranco unreachable: the domain lookup stores an error for the tab, nothing else breaks", () => {
  assert.equal(session.get(`tab_${NEWS_TAB}`)?.status, "error");
  assert.ok(fetched.includes(TRANCO_API), "the lookup tried the Tranco API");
  assert.ok(errors.slice(domainErrors).every((e) => e.startsWith("Domain detection failed")), errors.slice(domainErrors).join(" | "));
});
{
  const gmail = listeners["runtime.onMessage"].find((fn) => fn({ type: "phishi:status" }, { id: "test" }, () => {}) === true);
  const reply = await new Promise((res) => gmail({ type: "phishi:analyzeEmail", messageId: "after-outage" }, { id: "test", tab: { id: GMAIL_TAB } }, res));
  await check("...and Gmail still analyzes an email after the failed lookup", () => {
    assert.equal(reply.ok, true, reply.error);
    assert.equal(reply.data.risk.source, "model");
  });
}
trancoUp = true;
fetched.length = 0;
await navigate(NEWS_TAB, "https://news.example.com/");
await check("DOMAIN_DETECTION_READY true: the Tranco fixture lookup runs and stores status complete", () => {
  const result = session.get(`tab_${NEWS_TAB}`);
  assert.equal(result?.status, "complete", JSON.stringify(result));
  assert.deepEqual(fetched.filter((u) => u.startsWith("https://tranco-list.eu/")), [TRANCO_API, TRANCO_DOWNLOAD]);
});
await navigate(NEWS_TAB, "https://news.example.com/again");
await check("Tranco fixture: the next lookup uses the list in memory (no second download)", () => {
  assert.equal(fetched.filter((u) => u === TRANCO_DOWNLOAD).length, 1);
});

await check("the on-page warning is available only to the matching top-level yellow website", async () => {
  const request = { type: "phishi:getWebsiteWarning" };
  const url = mock.tabs.get(NEWS_TAB).url;
  const sender = { tab: { id: NEWS_TAB }, frameId: 0, url };
  const read = (extra = {}) => new Promise((resolve) => {
    for (const listener of listeners["runtime.onMessage"]) {
      if (listener(request, { ...sender, ...extra }, resolve) === true) return;
    }
    resolve(null);
  });
  const key = `tab_${NEWS_TAB}`;
  const previous = session.get(key);
  const result = { tabId: NEWS_TAB, url, status: "complete", hostname: "news.example.com",
    verdict: "possible-impersonation", impersonatedDomains: ["example.com"] };
  try {
    for (const score of [28, 66]) {
      session.set(key, { ...result, riskScore: score });
      assert.equal(await read(), null);
    }
    for (const score of [29, 65]) {
      session.set(key, { ...result, riskScore: score });
      const warning = await read();
      assert.equal(warning.message.tone, "tone-caution");
      assert.match(warning.message.text, new RegExp(`Website risk score: ${score} out of 100`));
      assert.equal(await read({ url: "https://other.example/" }), null);
      assert.equal(await read({ frameId: 1 }), null);
    }
    session.set(key, { ...result, riskScore: 65,
      homographsquattingVisualLookalikeMatches: ["paypal.com"] });
    assert.equal(await read(), null);
    await settings({ website: false });
    session.set(key, { ...result, riskScore: 29 });
    assert.equal(await read(), null);
  } finally {
    await settings({});
    session.set(key, previous);
  }
});

// ---- Storage keys ----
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
// Trackers never put a number on the icon. The popup shows the total.
await check("news tab badge: no tracker count, happy fish", () => {
  assert.equal(mock.badge[NEWS_TAB]?.text ?? "", "");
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
// Keys written by the website and tracker features (not the Gmail module's own bookkeeping).
const featureKeys = () => [...session.keys()].filter((k) => k.startsWith("tab_") || k.startsWith("trackers_tab_"));
await settings({ enabled: false });
await navigate(NEWS_TAB, "https://news.example.com/");
await trackerRequest(NEWS_TAB, "https://news.example.com");
await check("protection off: a navigation and a tracker request store nothing", () => assert.deepEqual(featureKeys(), []));
await settings({ enabled: true, trackers: false, website: false });
await navigate(NEWS_TAB, "https://news.example.com/");
await trackerRequest(NEWS_TAB, "https://news.example.com");
await check("feature switches off (trackers, website): nothing stored", () => assert.deepEqual(featureKeys(), []));
await settings({});

// ---- Email analysis through the real Gmail module ----
const gmailListener = listeners["runtime.onMessage"].find((fn) => fn({ type: "phishi:status" }, { id: "test" }, () => {}) === true);
const ask = (msg, tabId = GMAIL_TAB) => new Promise((res) => gmailListener(msg, { id: "test", tab: { id: tabId } }, res));
const EMAIL_KEY = "phishiEmailByTab";
const tabEmail = (tabId = GMAIL_TAB) => session.get(EMAIL_KEY)?.[tabId];
let seq = 0;
const report = (state, messageId, epoch, tabId = GMAIL_TAB) => ask({ type: "phishi:activeEmail", pageId: "page-1", seq: ++seq, state, messageId, epoch }, tabId);

logs.length = 0;
let reply = await ask({ type: "phishi:analyzeEmail", messageId: "m1" });
await check("email result: model score is the risk (72 -> danger, source model)", () => {
  assert.equal(reply.ok, true, reply.error);
  const { score, level, source } = reply.data.risk;
  assert.deepEqual({ score, level, source }, { score: 72, level: "danger", source: "model" });
  assert.equal(session.get("phishiRecent")?.[0]?.requestedId, "m1");
});
await check("analyzing alone sets no badge (only a report of the open email does)", () => {
  assert.ok(!mock.badge[GMAIL_TAB]?.text);
});
await report("pending", "m1");
await check("phishi:activeEmail pending: stored for the tab, badge cleared", () => {
  assert.equal(tabEmail()?.state, "pending");
  assert.equal(mock.badge[GMAIL_TAB]?.text, "");
});
const stored = await report("result", "m1", reply.data.epoch);
await check("phishi:activeEmail result: the worker's own result stored per tab; badge 72 alarmed", () => {
  assert.deepEqual(stored.data, { applied: true, state: "result", messageId: "m1" }, "reply confirms what was stored (the banner uses it)");
  assert.equal(tabEmail()?.state, "result");
  assert.equal(tabEmail()?.result?.risk?.score, 72);
  assert.equal(mock.badge[GMAIL_TAB]?.text, "72");
  assert.equal(mock.mood(GMAIL_TAB), "alarmed");
});
const older = await ask({ type: "phishi:activeEmail", pageId: "page-1", seq: seq - 1, state: "none", messageId: null });
await check("an older report from the same page is ignored", () => {
  assert.equal(older.data.applied, false);
  assert.equal(tabEmail()?.state, "result");
});

await trackerRequest(GMAIL_TAB, "https://mail.google.com");
await check("David's module records a tracker on the Gmail tab and the email badge stays", () => {
  assert.equal(session.get(`trackers_tab_${GMAIL_TAB}`)?.length, 1);
  assert.equal(mock.badge[GMAIL_TAB]?.text, "72");
});
await sleep(250);
await check("...and the email badge is still there after the tracker update", () => {
  assert.equal(mock.badge[GMAIL_TAB]?.text, "72");
  assert.equal(mock.mood(GMAIL_TAB), "alarmed");
});
await report("none", null);
await check("inbox (none): no email score and no tracker count", () => {
  assert.equal(mock.badge[GMAIL_TAB]?.text, "");
  assert.equal(mock.mood(GMAIL_TAB), "happy");
});

classifierReply = async () => { throw new Error("Could not establish connection. Receiving end does not exist."); };
classifierCalls = 0;
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m2" });
await check("model unavailable: rules-only result (source rules)", () => {
  assert.equal(reply.ok, true, reply.error);
  assert.equal(reply.data.risk.source, "rules");
});
await report("result", "m2", reply.data.epoch);
await check("rules-only: stored as unavailable, badge '!' (not the rules score), at most the wary fish", () => {
  assert.equal(tabEmail()?.state, "unavailable");
  assert.equal(mock.badge[GMAIL_TAB]?.text, "!");
  assert.notEqual(mock.mood(GMAIL_TAB), "alarmed");
});
await ask({ type: "phishi:analyzeEmail", messageId: "m2" });
await check("rules-only results are not cached: reopening runs the model again", () => assert.equal(classifierCalls, 2));
classifierReply = async () => ({ ok: true, data: { score: 72, threshold: 65, warning: true, probability: 0.72, odds: 0.9, modelId: "tiny-hashed-links-v1" } });

await check("logs never include the email body, subject or the OAuth token", () => {
  const all = logs.join("\n");
  assert.ok(all.includes("4. scored"), "stage logs were captured");
  for (const secret of ["Dear customer", "verify your account", "test-token"]) assert.ok(!all.includes(secret), secret);
});

// A scan that ran across a settings change.
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m1" });
const oldEpoch = reply.data.epoch;
await settings({ email: false });
await settings({ email: true });
await sleep(20);
await report("result", "m1", oldEpoch);
await check("a result checked before a settings change is dropped", () => assert.notEqual(tabEmail()?.state, "result"));

await report("result", "m1", (await ask({ type: "phishi:analyzeEmail", messageId: "m1" })).data.epoch);
await settings({ enabled: false });
await sleep(50);
await check("protection off: every tab's email state dropped, badges cleared, fish asleep", () => {
  assert.equal(tabEmail(), undefined);
  for (const tabId of [GMAIL_TAB, NEWS_TAB]) {
    assert.equal(mock.badge[tabId]?.text, "", `tab ${tabId}`);
    assert.equal(mock.mood(tabId), "asleep", `tab ${tabId}`);
  }
});
const fetchedBefore = fetched.length;
reply = await ask({ type: "phishi:analyzeEmail", messageId: "m3" });
await check("protection off: no scan (analyze returns off, Gmail API not called)", () => {
  assert.deepEqual(reply.data, { off: true });
  assert.equal(fetched.length, fetchedBefore);
});
await report("result", "m1", reply.data.epoch);
await check("protection off: a late result report is not stored", () => assert.notEqual(tabEmail()?.state, "result"));

await settings({});
await report("pending", "m1");
for (const fn of listeners["tabs.onRemoved"]) fn(GMAIL_TAB, {});
await sleep(20);
await check("closing the tab removes its email state", () => assert.equal(tabEmail(), undefined));

out(failures ? `\n${failures} check(s) failed` : "\nAll service-worker smoke checks passed.");
process.exit(failures ? 1 : 0);

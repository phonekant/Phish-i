// Badge and fish ownership (src/gmail/badge.js) with a mocked chrome API.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installChromeMock } from "./chrome-mock.mjs";

const mock = installChromeMock();
const { refreshBadge, EMAIL_BY_TAB_KEY, PENDING_BADGE } = await import("../src/gmail/badge.js");
const { LEVELS } = await import("../src/scoring/levels.js");

const GMAIL = 1, NEWS = 2;
mock.tabs.set(GMAIL, { id: GMAIL, url: "https://mail.google.com/mail/u/0/#inbox/FMfcgzQXJWDsKmVhtRxDqBzzNlbzVwWn" });
mock.tabs.set(NEWS, { id: NEWS, url: "https://news.example.com/" });
const color = (name) => LEVELS.find((l) => l.name === name).badge;
const settings = (s) => chrome.storage.local.set({ phishiSettings: { enabled: true, email: true, website: true, trackers: true, ...s } });
const open = (tabId, state, score, source = "model") => chrome.storage.session.set({
  [EMAIL_BY_TAB_KEY]: { [tabId]: { pageId: "p", seq: 1, state, messageId: "m1", ...(score ? { result: { messageId: "m1", risk: { score, source } } } : {}) } },
});
const trackers = (tabId, n) => chrome.storage.session.set({ [`trackers_tab_${tabId}`]: Array.from({ length: n }, (_, i) => ({ domain: `t${i}.com` })) });

beforeEach(async () => {
  chrome.storage.local.data.clear();
  chrome.storage.session.data.clear();
  for (const k of Object.keys(mock.badge)) delete mock.badge[k];
  await settings({});
});

test("email open on the Gmail tab: its score, level colour and fish win over trackers", async () => {
  await open(GMAIL, "result", 80);
  await trackers(GMAIL, 1);
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "80");
  assert.equal(mock.badge[GMAIL].color, color("danger"));
  assert.equal(mock.mood(GMAIL), "alarmed");
});

test("careful and low email scores use their own colour and fish", async () => {
  await open(GMAIL, "result", 40);
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "40");
  assert.equal(mock.mood(GMAIL), "wary");
  await open(GMAIL, "result", 12);
  await refreshBadge(GMAIL);
  assert.equal(mock.mood(GMAIL), "happy");
});

test("rules-only result (model didn't run): '!' instead of a number, careful colour, at most the wary fish", async () => {
  await open(GMAIL, "unavailable", 72, "rules");
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "!");
  assert.equal(mock.badge[GMAIL].color, color("careful"));
  assert.equal(mock.mood(GMAIL), "wary");
  await open(GMAIL, "unavailable", 12, "rules");
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "!");
  assert.equal(mock.mood(GMAIL), "happy");
});

test("model 64 vs 65: wary fish and yellow badge vs alarmed fish and red badge", async () => {
  await open(GMAIL, "result", 64);
  await refreshBadge(GMAIL);
  assert.deepEqual([mock.badge[GMAIL].text, mock.badge[GMAIL].color, mock.mood(GMAIL)], ["64", color("careful"), "wary"]);
  await open(GMAIL, "result", 65);
  await refreshBadge(GMAIL);
  assert.deepEqual([mock.badge[GMAIL].text, mock.badge[GMAIL].color, mock.mood(GMAIL)], ["65", color("danger"), "alarmed"]);
});

test("email being checked or failed: no number at all (no old score, no tracker count)", async () => {
  await trackers(GMAIL, 2);
  // Being checked shows "…" where the score will appear; a failed check shows nothing.
  for (const [state, text] of [["pending", PENDING_BADGE], ["error", ""]]) {
    await open(GMAIL, state);
    await refreshBadge(GMAIL);
    assert.equal(mock.badge[GMAIL].text, text, state);
    assert.equal(mock.mood(GMAIL), "happy", state);
  }
});

test("inbox (no open email) on Gmail: no badge and the happy fish, also with trackers", async () => {
  await open(GMAIL, "none");
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "");
  await trackers(GMAIL, 2);
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "");
  assert.equal(mock.mood(GMAIL), "happy");
});

test("a tab that is not Gmail never shows an email score", async () => {
  await open(NEWS, "result", 80); // e.g. state left behind when the tab moved away from Gmail
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
  assert.equal(mock.mood(NEWS), "happy");
});

// Trackers never put a number on the icon. The popup shows the total.
test("no open email: no tracker count on the icon, happy fish", async () => {
  await trackers(NEWS, 3);
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
  assert.equal(mock.mood(NEWS), "happy");
});

test("nothing to show: cleared badge, happy fish", async () => {
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
  assert.equal(mock.mood(NEWS), "happy");
});

test("protection off: badge cleared and the fish asleep, even with an email and trackers", async () => {
  await open(GMAIL, "result", 80);
  await trackers(GMAIL, 1);
  await settings({ enabled: false });
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "");
  assert.equal(mock.mood(GMAIL), "asleep");
});

test("email check off: no email score and no tracker count", async () => {
  await open(GMAIL, "result", 80);
  await trackers(GMAIL, 1);
  await settings({ email: false });
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "");
  assert.equal(mock.mood(GMAIL), "happy");
});

test("Block trackers off: no tracker count", async () => {
  await trackers(NEWS, 1);
  await settings({ trackers: false });
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
});

// Regression: closing a tab while its toolbar update runs logged "Unchecked runtime.lastError:
// No tab with id" in Chrome (setIcon with icon paths). A closed tab is normal cleanup; any other
// failure must still be logged.
test("a tab that closed during the update: refreshBadge finishes quietly", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  mock.closed.add(NEWS);
  try {
    await trackers(NEWS, 2);
    await refreshBadge(NEWS);
    assert.equal(mock.badge[NEWS], undefined); // nothing set on the closed tab
    assert.equal(logged.mock.callCount(), 0);
  } finally {
    mock.closed.delete(NEWS);
  }
  await refreshBadge(NEWS); // an open tab is still updated
  assert.equal(typeof mock.badge[NEWS]?.text, "string");
  assert.equal(mock.mood(NEWS), "happy");
});

test("any other toolbar failure is still logged", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  mock.fail("Could not load the icon.");
  try {
    await refreshBadge(NEWS);
  } finally {
    mock.fail(null);
  }
  assert.ok(logged.mock.callCount() >= 1);
  assert.match(String(logged.mock.calls[0].arguments[1]?.message ?? logged.mock.calls[0].arguments[1]), /Could not load the icon/);
});

test("website badge shows the latest score for the open page across refreshes", async () => {
  const tab = mock.tabs.get(NEWS);
  const store = (riskScore, extra = {}) => chrome.storage.session.set({
    [`tab_${NEWS}`]: { status: "complete", url: tab.url, riskScore, ...extra },
  });
  for (const [riskScore, level] of [[0, "low"], [28, "low"], [29, "careful"], [65, "careful"]]) {
    await store(riskScore);
    await refreshBadge(NEWS);
    await refreshBadge(NEWS);
    assert.equal(mock.badge[NEWS].text, String(riskScore));
    assert.equal(mock.badge[NEWS].color, color(level));
  }
  await store(65, { verdict: "known-phishing" });
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");

  await store(66);
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");

  await store(29);
  mock.tabs.set(NEWS, { ...tab, pendingUrl: "https://other.example/" });
  try {
    await refreshBadge(NEWS);
    assert.equal(mock.badge[NEWS].text, "");
  } finally {
    mock.tabs.set(NEWS, tab);
  }
});

test("spam with a low phishing score: SPAM in the careful colour, never green; phishing scores still win", async () => {
  const spam = (score) => chrome.storage.session.set({
    [EMAIL_BY_TAB_KEY]: { [GMAIL]: { pageId: "p", seq: 1, state: "result", messageId: "m1", result: { messageId: "m1", risk: { score, source: "model", spam: { gmail: true } } } } },
  });
  await spam(4);
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "SPAM");
  assert.equal(mock.badge[GMAIL].color, color("careful"));
  await spam(90);
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "90");
  assert.equal(mock.badge[GMAIL].color, color("danger"));
});

test("spamOf: only Gmail's Spam label makes an email spam", async () => {
  const { spamOf } = await import("../src/scoring/levels.js");
  assert.deepEqual(spamOf(["SPAM", "UNREAD"]), { gmail: true });
  assert.equal(spamOf(["INBOX", "CATEGORY_PROMOTIONS"]), null);
});

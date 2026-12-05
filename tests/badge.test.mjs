// Badge and fish ownership (src/gmail/badge.js) with a mocked chrome API.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installChromeMock } from "./chrome-mock.mjs";

const mock = installChromeMock();
const { refreshBadge, TRACKER_BADGE_COLOR } = await import("../src/gmail/badge.js");
const { LEVELS } = await import("../src/scoring/levels.js");

const GMAIL = 1, NEWS = 2;
const email = (score, source = "model") => ({ messageId: "m1", risk: { score, source } });
const settings = (s) => chrome.storage.local.set({ phishiSettings: { enabled: true, email: true, website: true, trackers: true, ...s } });

beforeEach(async () => {
  chrome.storage.local.data.clear();
  chrome.storage.session.data.clear();
  for (const k of Object.keys(mock.badge)) delete mock.badge[k];
  await settings({});
});

test("email open on the Gmail tab: its score, level colour and fish win over trackers", async () => {
  await chrome.storage.session.set({ phishiByTab: { [GMAIL]: "m1" }, phishiRecent: [email(80)], [`trackers_tab_${GMAIL}`]: [{ domain: "a.com" }] });
  await refreshBadge(GMAIL);
  assert.deepEqual({ ...mock.badge[GMAIL], path: undefined }, { text: "80", color: LEVELS[2].badge, path: undefined });
  assert.equal(mock.mood(GMAIL), "alarmed");
});

test("careful and low email scores use their own colour and fish", async () => {
  await chrome.storage.session.set({ phishiByTab: { [GMAIL]: "m1" }, phishiRecent: [email(40)] });
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "40");
  assert.equal(mock.mood(GMAIL), "wary");
  await chrome.storage.session.set({ phishiRecent: [email(12)] });
  await refreshBadge(GMAIL);
  assert.equal(mock.mood(GMAIL), "happy");
});

test("no open email: David's tracker count with the happy fish", async () => {
  await chrome.storage.session.set({ [`trackers_tab_${NEWS}`]: [{ domain: "a.com" }, { domain: "b.com" }, { domain: "c.com" }] });
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "3");
  assert.equal(mock.badge[NEWS].color, TRACKER_BADGE_COLOR);
  assert.equal(mock.mood(NEWS), "happy");
});

test("nothing to show: cleared badge, happy fish", async () => {
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
  assert.equal(mock.mood(NEWS), "happy");
});

test("protection off: badge cleared and the fish asleep, even with an email and trackers", async () => {
  await chrome.storage.session.set({ phishiByTab: { [GMAIL]: "m1" }, phishiRecent: [email(80)], [`trackers_tab_${GMAIL}`]: [{ domain: "a.com" }] });
  await settings({ enabled: false });
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "");
  assert.equal(mock.mood(GMAIL), "asleep");
});

test("email check off: no email score; tracker count still shows", async () => {
  await chrome.storage.session.set({ phishiByTab: { [GMAIL]: "m1" }, phishiRecent: [email(80)], [`trackers_tab_${GMAIL}`]: [{ domain: "a.com" }] });
  await settings({ email: false });
  await refreshBadge(GMAIL);
  assert.equal(mock.badge[GMAIL].text, "1");
  assert.equal(mock.mood(GMAIL), "happy");
});

test("Block trackers off: no tracker count", async () => {
  await chrome.storage.session.set({ [`trackers_tab_${NEWS}`]: [{ domain: "a.com" }] });
  await settings({ trackers: false });
  await refreshBadge(NEWS);
  assert.equal(mock.badge[NEWS].text, "");
});

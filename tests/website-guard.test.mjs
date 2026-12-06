// The guard sends a tab to the block page only for a high score on the page that the tab still shows,
// and only when the page copies a well-known website (or is a known phishing website).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installChromeMock } from "./chrome-mock.mjs";

const { tabs } = installChromeMock();
const updates = [];
chrome.tabs.update = async (tabId, { url }) => { updates.push([tabId, url]); };
const { initWebsiteGuard, ALLOWED_KEY } = await import("../src/block/guard.js");
initWebsiteGuard({ getTopSites: async () => new Set(["paypal.com", "google.com"]) });

const FAKE = "https://paypal.com.account-check.xyz/login";
const result = (riskScore, extra = {}) => ({
  status: "complete", tabId: 1, url: FAKE, hostname: "paypal.com.account-check.xyz", riskScore,
  impersonatedDomains: ["paypal.com.au", "paypal.com"], ...extra,
});
async function check(tab, stored) {
  updates.length = 0;
  tabs.set(1, { id: 1, ...tab });
  await chrome.storage.session.set({ tab_1: stored });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return updates.map(([, url]) => Object.fromEntries(new URL(url).searchParams));
}

test("score 65 or more on the open page: the tab goes to the block page", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(80)), [{ url: FAKE, real: "paypal.com" }]);
});

test("the page copies only websites that are not well known: no block", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(80, { impersonatedDomains: ["paypal.com.au"] })), []);
});

test("known phishing website: block, also when it copies a website that is not well known", async () => {
  const known = result(100, { verdict: "known-phishing", impersonatedDomains: ["nicos.co.jp"] });
  assert.deepEqual(await check({ url: FAKE }, known), [{ url: FAKE, real: "nicos.co.jp" }]);
});

test("the page still loads (pendingUrl): the tab goes to the block page", async () => {
  assert.deepEqual(await check({ url: "https://news.example/", pendingUrl: FAKE }, result(80)), [{ url: FAKE, real: "paypal.com" }]);
});

test("score under 65: no block", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(64)), []);
});

test("check not complete: no block", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(95, { status: "analyzing" })), []);
});

test("the user already left the page: no block", async () => {
  assert.deepEqual(await check({ url: "https://news.example/" }, result(95)), []);
});

test("the user chose to continue to this website: no block", async () => {
  await chrome.storage.session.set({ [ALLOWED_KEY]: ["paypal.com.account-check.xyz"] });
  assert.deepEqual(await check({ url: FAKE }, result(95)), []);
  await chrome.storage.session.set({ [ALLOWED_KEY]: [] });
});

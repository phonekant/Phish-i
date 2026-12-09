// The guard sends a tab to the block page only for a high score on the page that the tab still shows,
// and only when the page copies a well-known website (or is a known phishing website).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installChromeMock } from "./chrome-mock.mjs";

const { tabs } = installChromeMock();
const updates = [];
const openResults = [];
chrome.tabs.update = async (tabId, { url }) => { updates.push([tabId, url]); };
const { initWebsiteGuard, ALLOWED_KEY } = await import("../src/block/guard.js");
initWebsiteGuard({
  getTopSites: async () => new Map([["google.com", 0], ["paypal.com", 1], ["ex.co", 2], ["amazon.com", 3], ["amazon.co.uk", 4]]),
  onWebsiteOpen: (result) => openResults.push(result),
});

const FAKE = "https://paypal.com.account-check.xyz/login";
const result = (riskScore, extra = {}) => ({
  status: "complete", tabId: 1, url: FAKE, hostname: "paypal.com.account-check.xyz", riskScore,
  impersonatedDomains: ["google.com", "paypal.com.au", "paypal.com"],
  // A weak typo match to google.com, and the strong match: paypal.com at the start of the address.
  typosquattingMatches: [{ domain: "google.com", similarityScore: 0.86 }],
  levelsquattingMatches: [{ domain: "paypal.com", matchType: "levelsquatting: full hostname in domain" }, { domain: "paypal.com.au", matchType: "levelsquatting: full hostname in domain" }],
  ...extra,
});
async function check(tab, stored) {
  updates.length = 0;
  openResults.length = 0;
  tabs.set(1, { id: 1, ...tab });
  await chrome.storage.session.set({ tab_1: stored });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return updates.map(([, url]) => Object.fromEntries(new URL(url).searchParams));
}

test("score 65 or more on the open page: the tab goes to the block page", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(80)), [
    { url: FAKE, real: "paypal.com", score: "80", reason: "misleading-address" },
  ]);
});

test("the block page gets one destination per strong, trusted match", async () => {
  const amazonMatches = {
    levelsquattingMatches: [],
    typosquattingMatches: [
      { domain: "amazon.com", similarityScore: 0.98 },
      { domain: "amazon.co.uk", similarityScore: 0.96 },
      { domain: "amazon.co.uk", similarityScore: 0.95 },
      { domain: "google.com", similarityScore: 0.86 },
      { domain: "amazon.example", similarityScore: 0.97 },
    ],
  };
  const url = "https://amazoon.com/";
  await check({ url }, result(84, { ...amazonMatches, url, hostname: "amazoon.com" }));
  assert.equal(updates.length, 1);
  const params = new URL(updates[0][1]).searchParams;
  assert.equal(params.get("real"), "amazon.com");
  assert.deepEqual(params.getAll("alternative"), ["amazon.co.uk"]);
});

test("the page copies only websites that are not well known: no block", async () => {
  const onlyAu = { levelsquattingMatches: [{ domain: "paypal.com.au", matchType: "levelsquatting: full hostname in domain" }], typosquattingMatches: [] };
  assert.deepEqual(await check({ url: FAKE }, result(80, onlyAu)), []);
});

test("only a weak match to a well-known website: no block", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(80, { levelsquattingMatches: [] })), []);
});

test("brand name of 2 letters (ex.co): no block", async () => {
  const ex = { levelsquattingMatches: [], typosquattingMatches: [], combosquattingMatches: [{ domain: "ex.co", matchType: "combosquatting" }] };
  assert.deepEqual(await check({ url: FAKE }, result(75, ex)), []);
});

test("known phishing website: block, also when it copies a website that is not well known", async () => {
  const known = result(100, { verdict: "known-phishing", impersonatedDomains: ["nicos.co.jp"] });
  assert.deepEqual(await check({ url: FAKE }, known), [
    { url: FAKE, real: "nicos.co.jp", score: "100", reason: "known-phishing" },
  ]);
});

test("known phishing website without a brand still supplies the score and reason", async () => {
  const known = result(100, { verdict: "known-phishing", impersonatedDomains: [] });
  assert.deepEqual(await check({ url: FAKE }, known), [
    { url: FAKE, score: "100", reason: "known-phishing" },
  ]);
});

test("the page still loads (pendingUrl): the tab goes to the block page", async () => {
  assert.deepEqual(await check({ url: "https://news.example/", pendingUrl: FAKE }, result(80)), [
    { url: FAKE, real: "paypal.com", score: "80", reason: "misleading-address" },
  ]);
});

test("score under 65: no block", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(64)), []);
});

test("score 65 is eligible for a badge only when the blocking rules let the website stay open", async () => {
  assert.deepEqual(await check({ url: FAKE }, result(65)), [
    { url: FAKE, real: "paypal.com", score: "65", reason: "misleading-address" },
  ]);
  assert.deepEqual(openResults, []);

  const weakMatch = result(65, { levelsquattingMatches: [] });
  assert.deepEqual(await check({ url: FAKE }, weakMatch), []);
  assert.deepEqual(openResults, [weakMatch]);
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

// Regression: a tab that closed just before the block page opened left an unhandled
// "No tab with id" rejection in the service worker. A closed tab is normal cleanup.
test("the tab closes just before the block page opens: no error", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  const update = chrome.tabs.update;
  chrome.tabs.update = async (tabId) => { throw new Error(`No tab with id: ${tabId}.`); };
  try {
    await check({ url: FAKE }, result(80));
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    chrome.tabs.update = update;
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, []);
  assert.equal(logged.mock.callCount(), 0);
});

test("any other failure to open the block page is still logged", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const update = chrome.tabs.update;
  chrome.tabs.update = async () => { throw new Error("Cannot access a chrome:// URL"); };
  try {
    await check({ url: FAKE }, result(80));
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    chrome.tabs.update = update;
  }
  assert.equal(logged.mock.callCount(), 1);
  assert.match(String(logged.mock.calls[0].arguments[1]?.message), /Cannot access/);
});

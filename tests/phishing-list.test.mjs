// The Phishing Army list blocks reported phishing websites, but not well-known websites that are on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installChromeMock } from "./chrome-mock.mjs";

installChromeMock();
const fetched = [];
globalThis.fetch = async (url) => {
  fetched.push(url);
  if (url.startsWith("https://phishing.army/")) {
    return { ok: true, text: async () => "# comment\nevil-login.pages.dev\nfake-bank.com\ndub.sh\n" };
  }
  if (url.includes("/api/lists/")) return { ok: true, json: async () => ({ list_id: "T", available: true, download: "https://tranco-list.eu/download/T" }) };
  return { ok: true, text: async () => "1,google.com\n2,dub.sh\n" };
};
console.info = console.warn = () => {};
const { isListedPhishing, listedResult } = await import("../src/block/phishing-list.js");

test("a host on the list is phishing, also with www.", async () => {
  assert.equal(await isListedPhishing("evil-login.pages.dev"), true);
  assert.equal(await isListedPhishing("www.fake-bank.com"), true);
});

test("a host that is not on the list is not phishing", async () => {
  assert.equal(await isListedPhishing("pages.dev"), false);
  assert.equal(await isListedPhishing("google.com"), false);
});

test("a well-known website on the list (Tranco top 100,000) is not blocked", async () => {
  assert.equal(await isListedPhishing("dub.sh"), false);
});

test("the list is downloaded once and kept", async () => {
  assert.equal(fetched.filter((url) => url.startsWith("https://phishing.army/")).length, 1);
});

test("the result has the same form as a known-phishing result of the detector", () => {
  const result = listedResult("fake-bank.com");
  assert.equal(result.verdict, "known-phishing");
  assert.equal(result.riskScore, 100);
  assert.deepEqual(result.detectedIssues, ["Known phishing domain"]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { detectSpoofing } from "../backend/detector.js";
import { getSkeleton, normalizeHostname } from "../backend/domainNormalizer.js";

const AMAZON = "amazon.com";

async function detect(hostname, trustedDomains, options = {}) {
  return detectSpoofing(hostname, { ...options, trustedDomains });
}

test("real lookalike example: paypall.com is similar to paypal.com", async () => {
  const result = await detect("paypall.com", ["paypal.com"]);
  assert.equal(result.verdict, "possible-impersonation");
  assert.deepEqual(result.fuzzyMatches, [
    { domain: "paypal.com", similarityScore: 0.9091 }
  ]);
});

test("compares full domains and subdomains against the trusted list", async () => {
  const result = await detect("login.amazon.com", [AMAZON, "login.amazon.com"]);
  assert.equal(result.verdict, "trusted-domain");

  const lookalikeSubdomain = await detect("login.amaz0n.com", ["login.amazon.com"]);
  assert.equal(lookalikeSubdomain.verdict, "possible-impersonation");
  assert.equal(lookalikeSubdomain.fuzzyMatches[0].domain, "login.amazon.com");
});

test("supports multiple trusted domains belonging to one website", async () => {
  const trustedDomains = ["wnba.com", "stats.wnba.com"];
  const result = await detect("stats.wnba.com", trustedDomains);
  assert.equal(result.verdict, "trusted-domain");
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("algorithmically generated domains can produce no close matches", async () => {
  const result = await detect("c32DyQG9dyYtuB471Db.com", [AMAZON, "wnba.com"]);
  assert.equal(result.verdict, "no-match-found");
  // The current detector calls this result list fuzzyMatches (md_closest in
  // the checklist does not exist in the current implementation).
  assert.deepEqual(result.fuzzyMatches, []);
});

test("hostname case does not affect equality or matching", async () => {
  assert.equal(normalizeHostname("amAzOn.com"), AMAZON);
  const trusted = await detect("amAzOn.com", [AMAZON]);
  assert.equal(trusted.verdict, "trusted-domain");

  const lookalike = await detect("AmAz0N.com", [AMAZON]);
  assert.deepEqual(lookalike.fuzzyMatches.map((match) => match.domain), [AMAZON]);
});

test("Unicode with no letter-like resemblance does not match a trusted hostname", async () => {
  const result = await detect("⭐.example", ["amazon.com"]);
  assert.equal(result.verdict, "no-match-found");
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("Cyrillic a and Latin a have the same skeleton", async () => {
  const spoof = "аmazon.com"; // The first character is Cyrillic U+0430.
  assert.equal(getSkeleton(spoof), getSkeleton(AMAZON));
  const result = await detect(spoof, [AMAZON]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.exactMatches, [AMAZON]);
});

test("the œ ligature skeleton matches the two letters oe", async () => {
  assert.equal(getSkeleton("cœur.example"), getSkeleton("coeur.example"));
  const result = await detect("cœur.example", ["coeur.example"]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.exactMatches, ["coeur.example"]);
});

test("Unicode confusables and an additional spelling change report all evidence", async () => {
  const trustedDomains = ["amazon.com", "amazen.co"];
  const result = await detect("аmazen.com", trustedDomains);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.exactMatches, ["amazon.com"]);
  assert.deepEqual(result.fuzzyMatches, [
    { domain: "amazen.co", similarityScore: 0.9 }
  ]);
});

test("Unicode confusable combined with a digit substitution reports fuzzy evidence", async () => {
  const result = await detect("аmaz0n.com", [AMAZON]);
  assert.equal(result.verdict, "possible-impersonation");
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, [
    { domain: AMAZON, similarityScore: 0.9 }
  ]);
});

test("returns the complete accurate list of possible trusted impersonations", async () => {
  const trustedDomains = ["amazon.co.uk", "amazo.co.uk", "amazom.co.us", "amazon.co.us"];
  const result = await detect("amazom.co.uk", trustedDomains);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, [
    { domain: "amazo.co.uk", similarityScore: 0.9167 },
    { domain: "amazom.co.us", similarityScore: 0.9167 },
    { domain: "amazon.co.uk", similarityScore: 0.9167 }
  ]);
});

test("reports an empty close-match list when no trusted hostname is similar", async () => {
  const result = await detect("qzxv.example", [AMAZON, "wnba.com"]);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("an exact skeleton match is reported as a homograph", async () => {
  const result = await detect("аmazon.com", [AMAZON]);
  assert.deepEqual(result.exactMatches, [AMAZON]);
  assert.equal(result.verdict, "likely-impersonation");
});

test("google.com does not alert when similar domains are listed", async () => {
  const result = await detect("google.com", ["google.com", "goog1e.com", "googel.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("att.com does not alert when similar domains are listed", async () => {
  const result = await detect("att.com", ["att.com", "attx.com", "attt.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("paypal.com does not alert when similar domains are listed", async () => {
  const result = await detect("paypal.com", ["paypal.com", "paypa1.com", "paypall.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("facebook.com does not alert when similar domains are listed", async () => {
  const result = await detect("facebook.com", ["facebook.com", "facebo0k.com", "faceboook.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("irs.gov does not alert when similar domains are listed", async () => {
  const result = await detect("irs.gov", ["irs.gov", "ir5.gov", "irss.gov"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("verizon.com does not alert when similar domains are listed", async () => {
  const result = await detect("verizon.com", ["verizon.com", "veriz0n.com", "verizonn.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("jpmorgan.com does not alert when similar domains are listed", async () => {
  const result = await detect("jpmorgan.com", ["jpmorgan.com", "jpmorgam.com", "jpmorgann.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("irs.com is reported as a possible spoof of irs.gov at a threshold that includes the TLD variation", async () => {
  const result = await detect("irs.com", ["irs.gov"], { similarityThreshold: 0.7 });
  assert.equal(result.verdict, "possible-impersonation");
  assert.deepEqual(result.fuzzyMatches, [
    { domain: "irs.gov", similarityScore: 0.7143 }
  ]);
});

test("includes multiple fuzzy matches and an exact homograph match", async () => {
  const result = await detect("аmazon.com", ["amazon.com", "amazom.com", "amazun.com"]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.exactMatches, ["amazon.com"]);
  assert.deepEqual(result.fuzzyMatches, [
    { domain: "amazom.com", similarityScore: 0.9 },
    { domain: "amazun.com", similarityScore: 0.9 }
  ]);
});

test("trusted hostname wins over its own homograph and fuzzy candidates", async () => {
  const result = await detect("amazon.com", ["amazon.com", "аmazon.com", "amazom.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

test("IP addresses are returned as not-a-domain", async () => {
  const result = await detect("192.0.2.1", [AMAZON]);
  assert.equal(result.verdict, "not-a-domain");
  assert.equal(result.hostname, "192.0.2.1");
  assert.deepEqual(result.exactMatches, []);
  assert.deepEqual(result.fuzzyMatches, []);
});

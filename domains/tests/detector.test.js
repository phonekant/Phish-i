import test from "node:test";
import assert from "node:assert/strict";
import { detectSpoofing } from "../backend/detector.js";
import { getSkeleton, normalizeHostname } from "../backend/domainNormalizer.js";
import { KNOWN_PHISHING_DOMAINS } from "../data/known-phishing-domains.js";

async function detect(hostname, trustedDomains, options = {}) {
  return detectSpoofing(hostname, { ...options, trustedDomains });
}

test("real lookalike example: paypall.com is similar to paypal.com", async () => {
  const result = await detect("paypall.com", ["paypal.com"]);
  assert.equal(result.verdict, "possible-impersonation");
  assert.deepEqual(result.typosquattingMatches, [
    { domain: "paypal.com", similarityScore: 0.9167 }
  ]);
});

test("compares full domains and subdomains against the trusted list", async () => {
  const result = await detect("login.amazon.com", ["amazon.com", "login.amazon.com"]);
  assert.equal(result.verdict, "trusted-domain");

  const lookalikeSubdomain = await detect("login.amaz0n.com", ["login.amazon.com"]);
  assert.equal(lookalikeSubdomain.verdict, "possible-impersonation");
  assert.ok(lookalikeSubdomain.homographsquattingVisualLookalikeMatches.includes("login.amazon.com"));
});

test("supports multiple trusted domains belonging to one website", async () => {
  const trustedDomains = ["wnba.com", "stats.wnba.com"];
  const result = await detect("stats.wnba.com", trustedDomains);
  assert.equal(result.verdict, "trusted-domain");
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("algorithmically generated domains can produce no close matches", async () => {
  const result = await detect("c32DyQG9dyYtuB471Db.com", ["amazon.com", "wnba.com"]);
  assert.equal(result.verdict, "no-match-found");
  assert.deepEqual(result.typosquattingMatches, []);
});

test("hostname case does not affect equality or matching", async () => {
  assert.equal(normalizeHostname("amAzOn.com"), "amazon.com");
  const trusted = await detect("amAzOn.com", ["amazon.com"]);
  assert.equal(trusted.verdict, "trusted-domain");

  const lookalike = await detect("AmAz0N.com", ["amazon.com"]);
  assert.ok(lookalike.homographsquattingVisualLookalikeMatches.includes("amazon.com"));
});

test("Unicode with no letter-like resemblance does not match a trusted hostname", async () => {
  const result = await detect("⭐.example", ["amazon.com"]);
  assert.equal(result.verdict, "no-match-found");
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("Cyrillic a and Latin a have the same skeleton", async () => {
  const spoof = "аmazon.com"; // The first character is Cyrillic U+0430.
  assert.equal(getSkeleton(spoof), getSkeleton("amazon.com"));
  const result = await detect(spoof, ["amazon.com"]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.homographsquattingMatches, ["amazon.com"]);
});

test("the œ ligature skeleton matches the two letters oe", async () => {
  assert.equal(getSkeleton("cœur.example"), getSkeleton("coeur.example"));
  const result = await detect("cœur.example", ["coeur.example"]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.homographsquattingMatches, ["coeur.example"]);
});

test("Unicode confusables and an additional spelling change report all evidence", async () => {
  const trustedDomains = ["amazon.com", "amazen.co"];
  const result = await detect("аmazen.com", trustedDomains);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.homographsquattingMatches, ["amazen.co"]);
  assert.deepEqual(result.typosquattingMatches, [{ domain: "amazon.com", similarityScore: 0.9167 }]);
});

test("Unicode confusable combined with a digit substitution reports fuzzy evidence", async () => {
  const result = await detect("аmaz0n.com", ["amazon.com"]); // One has Cyrillic a
  assert.equal(result.verdict, "possible-impersonation");
  assert.ok(result.homographsquattingVisualLookalikeMatches.includes("amazon.com"));
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, [{ domain: "amazon.com", similarityScore: 0.9167 }]);
});

test("returns the complete accurate list of possible trusted impersonations", async () => {
  const trustedDomains = ["amazon.co.uk", "amazo.co.uk", "amazom.co.us", "amazon.co.us"];
  const result = await detect("amazom.co.uk", trustedDomains);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, [
    { domain: "amazom.co.us", similarityScore: 0.9286 },
    { domain: "amazon.co.uk", similarityScore: 0.9286 },
    { domain: "amazo.co.uk", similarityScore: 0.8571 },
    { domain: "amazon.co.us", similarityScore: 0.8571 }
  ]);
});

test("reports an empty close-match list when no trusted hostname is similar", async () => {
  const result = await detect("qzxv.example", ["amazon.com", "wnba.com"]);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("an exact skeleton match is reported as a homograph", async () => {
  const result = await detect("аmazon.com", ["amazon.com"]);
  assert.deepEqual(result.homographsquattingMatches, ["amazon.com"]);
  assert.equal(result.verdict, "likely-impersonation");
});

test("google.com does not alert when similar domains are listed", async () => {
  const result = await detect("google.com", ["google.com", "goog1e.com", "googel.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("att.com does not alert when similar domains are listed", async () => {
  const result = await detect("att.com", ["att.com", "attx.com", "attt.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("paypal.com does not alert when similar domains are listed", async () => {
  const result = await detect("paypal.com", ["paypal.com", "paypa1.com", "paypall.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("facebook.com does not alert when similar domains are listed", async () => {
  const result = await detect("facebook.com", ["facebook.com", "facebo0k.com", "faceboook.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("irs.gov does not alert when similar domains are listed", async () => {
  const result = await detect("irs.gov", ["irs.gov", "ir5.gov", "irss.gov"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("verizon.com does not alert when similar domains are listed", async () => {
  const result = await detect("verizon.com", ["verizon.com", "veriz0n.com", "verizonn.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("jpmorgan.com does not alert when similar domains are listed", async () => {
  const result = await detect("jpmorgan.com", ["jpmorgan.com", "jpmorgam.com", "jpmorgann.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.equal(result.riskScore, 0);
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("includes multiple fuzzy matches and an exact homograph match", async () => {
  const result = await detect("аmazon.com", ["amazon.com", "amazom.com", "amazun.com"]);
  assert.equal(result.verdict, "likely-impersonation");
  assert.deepEqual(result.homographsquattingMatches, ["amazon.com"]);
  assert.deepEqual(result.typosquattingMatches, [
    { domain: "amazom.com", similarityScore: 0.9231 },
    { domain: "amazun.com", similarityScore: 0.9167 }
  ]);
});

test("trusted hostname wins over its own homograph and fuzzy candidates", async () => {
  const result = await detect("amazon.com", ["amazon.com", "аmazon.com", "amazom.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("unrelated websites have zero risk against www.gob.mx and www.googleapis.com", async () => {
  const trustedDomains = ["www.gob.mx", "www.googleapis.com"];
  const result1 = await detect("francislewishs.org", trustedDomains);
  const result2 = await detect("smcisd.net", trustedDomains);
  const result3 = await detect("falmouthschools.org", trustedDomains);

  for (const result of [result1, result2, result3]) {
    assert.equal(result.riskScore, 0);
    assert.deepEqual(result.homographsquattingMatches, []);
    assert.deepEqual(result.levelsquattingMatches, []);
    assert.deepEqual(result.typosquattingMatches, []);
    assert.deepEqual(result.combosquattingMatches, []);
    assert.deepEqual(result.homographsquattingVisualLookalikeMatches, []);
  }
});

test("IP addresses are returned as not-a-domain", async () => {
  const result = await detect("192.0.2.1", ["amazon.com"]);
  assert.equal(result.verdict, "not-a-domain");
  assert.equal(result.hostname, "192.0.2.1");
  assert.deepEqual(result.homographsquattingMatches, []);
  assert.deepEqual(result.typosquattingMatches, []);
});

test("a trusted brand label alone in a subdomain is a lower-confidence spoofing signal", async () => {
  const result = await detect("netflix.attacker.com.br", ["netflix.com"]);
  assert.equal(result.verdict, "possible-impersonation");
  assert.equal(result.riskLevel, "moderate");
  assert.deepEqual(result.levelsquattingMatches, [
    {
      domain: "netflix.com",
      matchType: "levelsquatting: website/brand name in subdomain",
      registrableDomain: "attacker.com.br"
    }
  ]);
});

for (const { domain, label } of [
  { domain: "google-recovery.example.org", label: "google-recovery" },
  { domain: "googlerecovery.example.org", label: "googlerecovery" }
]) {
  test(`${domain} detects a combo term in its subdomain label`, async () => {
    const result = await detect(domain, ["google.com"]);
    assert.ok(result.combosquattingMatches.some((match) =>
      match.domain === "google.com" &&
      match.matchedLabel === label &&
      match.location === "subdomain"
    ));
  });
}

// Black-box behavior checks: these assert externally visible outcomes without
// depending on the detector's internal matching implementation.
test("black-box: normalizes a URL, hostname case, and trailing root dot", async () => {
  const result = await detect("HTTPS://AMAZON.COM./account", ["amazon.com"]);
  assert.equal(result.verdict, "trusted-domain");
  assert.deepEqual(result.impersonatedDomains, []);
});

test("black-box: an exact known phishing hostname reports its legitimate target", async () => {
  const result = await detect("ATT-RSSHELP.COM.", ["att.com"]);
  assert.equal(result.verdict, "known-phishing");
  assert.deepEqual(result.impersonatedDomains, ["att.com"]);
});

test("black-box: a domain embedded before an unrelated registrable domain is flagged", async () => {
  const result = await detect("paypal.com.attacker.net", ["paypal.com"]);
  assert.ok(result.impersonatedDomains.includes("paypal.com"));
  assert.notEqual(result.verdict, "no-match-found");
});

test("black-box: a brand plus a support term is flagged as an impersonation", async () => {
  const result = await detect("amazon-support.com", ["amazon.com"]);
  assert.ok(result.impersonatedDomains.includes("amazon.com"));
  assert.notEqual(result.verdict, "no-match-found");
});

test("black-box: a Unicode confusable is reported against its Latin hostname", async () => {
  const result = await detect("аmazon.com", ["amazon.com"]); // First letter is Cyrillic U+0430.
  assert.ok(result.impersonatedDomains.includes("amazon.com"));
  assert.ok(["likely-impersonation", "possible-impersonation"].includes(result.verdict));
});

test("black-box: a typo lookalike is reported against its legitimate hostname", async () => {
  const result = await detect("paypall.com", ["paypal.com"]);
  assert.ok(result.impersonatedDomains.includes("paypal.com"));
  assert.equal(result.verdict, "possible-impersonation");
});

test("black-box: a normal subdomain of a trusted site is not treated as levelsquatting", async () => {
  const result = await detect("login.paypal.com", ["paypal.com"]);
  assert.deepEqual(result.levelsquattingMatches, []);
  assert.deepEqual(result.impersonatedDomains, []);
});

test("black-box: an unrelated domain produces no impersonation match", async () => {
  const result = await detect("qzxv-example.invalid", ["amazon.com", "paypal.com"]);
  assert.equal(result.verdict, "no-match-found");
  assert.deepEqual(result.impersonatedDomains, []);
});

test("black-box: IPv4 addresses are not evaluated as domains", async () => {
  const result = await detect("192.0.2.10", ["amazon.com"]);
  assert.equal(result.verdict, "not-a-domain");
  assert.deepEqual(result.impersonatedDomains, []);
});

test("black-box: invalid similarity thresholds are rejected", async () => {
  await assert.rejects(
    detect("amazon.com", ["amazon.com"], { similarityThreshold: 1.01 }),
    RangeError
  );
});

const knownPhishingExamples = [
  { phishingDomain: "att-rsshelp.com", legitimateDomain: "att.com" },
  { phishingDomain: "paypal-opladen.be", legitimateDomain: "paypal.com" },
  { phishingDomain: "login.microsoftonline.ccisystems.us", legitimateDomain: "microsoft.com" },
  { phishingDomain: "dhlinfos.link", legitimateDomain: "dhl.com" },
  { phishingDomain: "facebookztv.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "irs-contact-payments.com", legitimateDomain: "irs.gov" },
  { phishingDomain: "loginnnaolcccom.weebly.com", legitimateDomain: "verizon.com" },
  { phishingDomain: "cufjaj.id", legitimateDomain: "nicos.co.jp" },
  { phishingDomain: "adobe-pdf-sick-alley.surge.sh", legitimateDomain: "adobe.com" },
  { phishingDomain: "login-amazon-account.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "apple-grx-support-online.com", legitimateDomain: "apple.com" },
  { phishingDomain: "connect-secure-wellsfargo-com.herokuapp.com", legitimateDomain: "wellsfargo.com" },
  { phishingDomain: "www.ebay8.bar", legitimateDomain: "ebay.com" },
  { phishingDomain: "uzzmuqwv.naveicoipa.tech", legitimateDomain: "naver.com" },
  { phishingDomain: "instagram-com-p.proxy.webtoppings.bar", legitimateDomain: "instagram.com" },
  { phishingDomain: "joingrub-whatsapp-pistol90.duckdns.org", legitimateDomain: "whatsapp.com" },
  { phishingDomain: "rakutentk.com", legitimateDomain: "rakuten.co.jp" },
  { phishingDomain: "www.jreast.co.jp.card.servicelist.bcens.net", legitimateDomain: "jreast.co.jp" },
  { phishingDomain: "webcome-aexp.com", legitimateDomain: "americanexpress.com" },
  { phishingDomain: "aupay.kddi-fshruyrt.com", legitimateDomain: "kddi.com" },
  { phishingDomain: "office365loginonlinemicrosoft.weebly.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "safemailschaseonlineserviceupgrade09.weebly.com", legitimateDomain: "chase.com" },
  { phishingDomain: "aeon-ver1fy.shop", legitimateDomain: "aeon.co.jp" },
  { phishingDomain: "myoptus.mobi", legitimateDomain: "optus.com.au" },
  { phishingDomain: "supp0rt-coinbase.com", legitimateDomain: "coinbase.com" },
  { phishingDomain: "portalbradesco-acesso.com", legitimateDomain: "bradesco.com.br" },
  { phishingDomain: "lnternetbanklng-caixa.com", legitimateDomain: "caixa.gov.br" },
  { phishingDomain: "www.jcb-co-jp.ascaceeccea.ioukrg.top", legitimateDomain: "jcb.co.jp" },
  { phishingDomain: "ing-ingdirect-movil.com", legitimateDomain: "ing.com" },
  { phishingDomain: "hsbc-bm-online.com", legitimateDomain: "hsbc.com" },
  { phishingDomain: "renew-netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "smbc.co.jp.xazee.com", legitimateDomain: "smbc.co.jp" },
  { phishingDomain: "nuvip2.ru", legitimateDomain: "nubank.com.br" },
  { phishingDomain: "www.bankmillenium-pl.com", legitimateDomain: "bankmillennium.pl" },
  { phishingDomain: "sun.pollice.xyz", legitimateDomain: "npa.go.jp" },
  { phishingDomain: "powiadomienieallegro.net", legitimateDomain: "allegro.pl" },
  { phishingDomain: "www.inpost-polska-lox.order9512951.info", legitimateDomain: "inpost.pl" },
  { phishingDomain: "correosa.online", legitimateDomain: "correos.es" },
  { phishingDomain: "fedexpress-couriers.com", legitimateDomain: "fedex.com" },
  { phishingDomain: "linkkedin-2.weebly.com", legitimateDomain: "linkedin.com" },
  { phishingDomain: "uspstrack-7518276417-addressredelivery-itemnumber.netlify.app", legitimateDomain: "usps.com" },
  { phishingDomain: "www.googlecom.vn10000.cc", legitimateDomain: "google.com" },
  { phishingDomain: "baanofamericase8.hostfree.pw", legitimateDomain: "bankofamerica.com" },
  { phishingDomain: "dpd-info.net", legitimateDomain: "dpd.com" },
  { phishingDomain: "silly-itauu.netlify.app", legitimateDomain: "itau.com.br" },
  { phishingDomain: "gift-steam-discord.com", legitimateDomain: "steampowered.com" },
  { phishingDomain: "swiss-comch.duckdns.org", legitimateDomain: "swisscom.ch" },
  { phishingDomain: "mexce.live", legitimateDomain: "lexisnexis.com" },
  { phishingDomain: "orange-france24.yolasite.com", legitimateDomain: "orange.com" },
  { phishingDomain: "www.swiss-post-ch.com", legitimateDomain: "post.ch" }
];

for (const { phishingDomain, legitimateDomain } of knownPhishingExamples) {
  test(`${phishingDomain} is flagged and lists ${legitimateDomain} as an impersonation target`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);
    assert.equal(result.verdict, "known-phishing");
    assert.deepEqual(result.impersonatedDomains, [legitimateDomain]);
    assert.deepEqual(result.knownPhishingMatches, [{ phishingDomain, legitimateDomain }]);
  });
}

test("known phishing list contains the supplied phishing examples", () => {
  assert.deepEqual(KNOWN_PHISHING_DOMAINS, knownPhishingExamples);
});

const typosquattingExamples = [
  { phishingDomain: "gooogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "faceb0ok.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "microisoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "amaz0n.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypa1.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "g00gle.com", legitimateDomain: "google.com" },
  { phishingDomain: "micros0ft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "faceb00k.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "app1e.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netf1ix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazn.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypl.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "facebok.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "aple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflx.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amaazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypaal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gooogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "miccrosoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "faceebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "appple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netfllix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amzaon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "payapl.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "goolge.com", legitimateDomain: "google.com" },
  { phishingDomain: "micorsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "faceboko.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "appie.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netlfix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazonn.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypall.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gooogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "faceboook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "netfllix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "welsfargo.com", legitimateDomain: "wellsfargo.com" },
  { phishingDomain: "bankofameria.com", legitimateDomain: "bankofamerica.com" },
  { phishingDomain: "bankofamericaa.com", legitimateDomain: "bankofamerica.com" },
  { phishingDomain: "linkedln.com", legitimateDomain: "linkedin.com" },
  { phishingDomain: "dropboxx.com", legitimateDomain: "dropbox.com" },
  { phishingDomain: "spotfy.com", legitimateDomain: "spotify.com" },
  { phishingDomain: "pay-pal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "face-book.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "micro-soft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "net-flix.com", legitimateDomain: "netflix.com" }
];

for (const { phishingDomain, legitimateDomain } of typosquattingExamples) {
  test(`${phishingDomain} alerts and lists ${legitimateDomain} as an impersonation target`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.verdict === "likely-impersonation" || result.verdict === "possible-impersonation",
      `Expected an impersonation alert for ${phishingDomain}, got ${result.verdict}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in the impersonated domains for ${phishingDomain}; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const nonTyposquattingExamples = [
  { phishingDomain: "weather.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "spotify.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "wikipedia.org", legitimateDomain: "google.com" },
  { phishingDomain: "github.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "reddit.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "adobe.com", legitimateDomain: "apple.com" },
  { phishingDomain: "linkedin.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazonshopping.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypalservices.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "googleworkspace.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoftoffice.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "appleservices.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflixstreaming.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "facebookmarketplace.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "amazon-sunshine.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-gardening.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-mountain.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-weather.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-orchard.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-cooking.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "www.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "aws.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "mail.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "drive.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "support.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "developer.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "www.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "www.netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "weather.co.uk", legitimateDomain: "amazon.co.uk" },
  { phishingDomain: "spotify.com.br", legitimateDomain: "paypal.com.br" },
  { phishingDomain: "wikipedia.co.uk", legitimateDomain: "google.co.uk" },
  { phishingDomain: "github.com.br", legitimateDomain: "microsoft.com.br" },
  { phishingDomain: "internationalweatherforecast.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "onlinegardeningstore.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "mountaintravelguide.com", legitimateDomain: "google.com" },
  { phishingDomain: "digitalphotographytools.com", legitimateDomain: "apple.com" }
];

for (const { phishingDomain, legitimateDomain } of nonTyposquattingExamples) {
  test(`${phishingDomain} is not classified as typosquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);
    assert.deepEqual(result.typosquattingMatches, []);
  });
}

const homographsquattingExamples = [
  { phishingDomain: "аmazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "microsofŧ.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "wnbá.com", legitimateDomain: "wnba.com" },
  { phishingDomain: "аmazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "раypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gооgle.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsоft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "аpple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netfliх.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "facebоok.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "арple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "pαypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gοogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsοft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "аmazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "netfliχ.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "аmаzon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "pаypаl.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gооgle.com", legitimateDomain: "google.com" },
  { phishingDomain: "micrоsоft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "fаcebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "аpple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "аmazon.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "раypal.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "gооgle.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "microsоft.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "аmazon.co.uk", legitimateDomain: "amazon.co.uk" },
  { phishingDomain: "раypal.com.br", legitimateDomain: "paypal.com.br" },
  { phishingDomain: "gооgle.co.uk", legitimateDomain: "google.co.uk" },
  { phishingDomain: "g00gle.com", legitimateDomain: "google.com" },
  { phishingDomain: "micr0s0ft.com", legitimateDomain: "microsoft.com" }
];

for (const { phishingDomain, legitimateDomain } of homographsquattingExamples) {
  test(`${phishingDomain} alerts and lists ${legitimateDomain} as an impersonation target`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.verdict === "likely-impersonation" || result.verdict === "possible-impersonation",
      `Expected an impersonation alert for ${phishingDomain}, got ${result.verdict}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in the impersonated domains for ${phishingDomain}; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const nonHomographsquattingExamples = [
  { phishingDomain: "weather.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "spotify.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "wikipedia.org", legitimateDomain: "google.com" },
  { phishingDomain: "github.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "reddit.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "adobe.com", legitimateDomain: "apple.com" },
  { phishingDomain: "linkedin.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazonn.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypall.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "googlee.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsofts.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "applee.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflixx.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazn.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypl.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "aple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "amzaon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "payapl.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "goolge.com", legitimateDomain: "google.com" },
  { phishingDomain: "micorsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "alppe.com", legitimateDomain: "apple.com" },
  { phishingDomain: "amazon-support.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-account.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-security.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-support.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-billing.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "www.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "aws.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "mail.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "drive.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "support.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "developer.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "www.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "www.netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazon.co.uk", legitimateDomain: "amazon.co.uk" },
  { phishingDomain: "paypal.com.br", legitimateDomain: "paypal.com.br" },
  { phishingDomain: "google.co.uk", legitimateDomain: "google.co.uk" },
  { phishingDomain: "microsoft.com.br", legitimateDomain: "microsoft.com.br" }
];

for (const { phishingDomain, legitimateDomain } of nonHomographsquattingExamples) {
  test(`${phishingDomain} is not classified as homographsquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);
    assert.deepEqual(result.homographsquattingMatches, []);
  });
}

const levelsquattingExamples = [
  { phishingDomain: "safety.microsoft.com.mdmfmztwjj.l6kan7uf04p102xmpq.bid", legitimateDomain: "safety.microsoft.com" },
  { phishingDomain: "wnba.com.jskldfj3290jfs.com", legitimateDomain: "wnba.com" },
  { phishingDomain: "paypal.evil.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "paypal.com.secure.login.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "paypal.com.attacker.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "login.paypal.com.evil.org", legitimateDomain: "paypal.com" },
  { phishingDomain: "paypal.com.evil.co.uk", legitimateDomain: "paypal.com" },
  { phishingDomain: "paypal.com.evil.weebly.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "PAYPAL.com.attacker.net.", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazon.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "google.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple.example.net", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix.example.org", legitimateDomain: "netflix.com" },
  { phishingDomain: "facebook.example.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "chase.example.net", legitimateDomain: "chase.com" },
  { phishingDomain: "amazon-login.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-secure.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-account.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "g00gle-account.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-support.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-security.example.net", legitimateDomain: "apple.com" },
  { phishingDomain: "login.amazon.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "secure.paypal.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "account.google.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "support.microsoft.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "verify.apple.example.net", legitimateDomain: "apple.com" },
  { phishingDomain: "billing.netflix.example.org", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazon.attacker.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal.attacker.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "google.attacker.org", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft.attacker.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple.attacker.net", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix.attacker.org", legitimateDomain: "netflix.com" },
  { phishingDomain: "login.account.amazon.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "secure.payment.paypal.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "verify.account.google.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "support.login.microsoft.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "amazon.attacker.co.uk", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal.attacker.co.uk", legitimateDomain: "paypal.com" },
  { phishingDomain: "google.attacker.com.br", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft.attacker.com.br", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple.attacker.co.uk", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix.attacker.com.br", legitimateDomain: "netflix.com" },
  { phishingDomain: "micr0s0ft.attacker.com", legitimateDomain: "microsoft.com" }
];

for (const { phishingDomain, legitimateDomain } of levelsquattingExamples) {
  test(`${phishingDomain} alerts and lists ${legitimateDomain} as an impersonation target`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.verdict === "likely-impersonation" || result.verdict === "possible-impersonation",
      `Expected an impersonation alert for ${phishingDomain}, got ${result.verdict}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in the impersonated domains for ${phishingDomain}; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const nonLevelsquattingExamples = [
  { phishingDomain: "login.paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "www.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "pay-pal.com.evil.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "aws.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "www.paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "www.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "mail.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "drive.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "www.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "support.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "www.netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "www.facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "amazon-support.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-account.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-security.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-support.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-billing.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "appletree.example.com", legitimateDomain: "apple.com" },
  { phishingDomain: "googleplex.example.net", legitimateDomain: "google.com" },
  { phishingDomain: "notpaypal.example.org", legitimateDomain: "paypal.com" },
  { phishingDomain: "netflixer.example.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "superamazon.example.net", legitimateDomain: "amazon.com" },
  { phishingDomain: "microsofted.example.org", legitimateDomain: "microsoft.com" },
  { phishingDomain: "login.example.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "secure.example.net", legitimateDomain: "paypal.com" },
  { phishingDomain: "account.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "support.example.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "verify.example.net", legitimateDomain: "apple.com" },
  { phishingDomain: "example.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "example.paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "example.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "example.microsoft.com", legitimateDomain: "microsoft.com" }
];

for (const { phishingDomain, legitimateDomain } of nonLevelsquattingExamples) {
  test(`${phishingDomain} is not classified as levelsquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);
    assert.deepEqual(result.levelsquattingMatches, []);
  });
}

const combosquattingExamples = [
  { phishingDomain: "amazon-support.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "netflix-help.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "wnba-payments.com", legitimateDomain: "wnba.com" },
  { phishingDomain: "paypal-support-help-login.gov", legitimateDomain: "paypal.gov" },
  { phishingDomain: "jpmorgan-help.com", legitimateDomain: "jpmorgan.com" },
  { phishingDomain: "paypal-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "microsoft-account.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "netflix-billing.example.org", legitimateDomain: "netflix.com" },
  { phishingDomain: "apple-security.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-billing.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "google-verify.com", legitimateDomain: "google.com" },
  { phishingDomain: "chase-online.com", legitimateDomain: "chase.com" },
  { phishingDomain: "facebook-login.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "support-amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "login-paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "account-microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "secure-apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "billing-netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "verify-google.com", legitimateDomain: "google.com" },
  { phishingDomain: "online-chase.com", legitimateDomain: "chase.com" },
  { phishingDomain: "login-facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "amazonsupport.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypallogin.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "helppaypallogin.google.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "microsoftaccount.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "applesecurity.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflixbilling.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "googleverify.com", legitimateDomain: "google.com" },
  { phishingDomain: "chaseonline.com", legitimateDomain: "chase.com" },
  { phishingDomain: "facebooklogin.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "amazon-account-verification.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-secure-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "microsoft-account-security.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-support-verify.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-payment-update.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "google-account-recovery.com", legitimateDomain: "google.com" },
  { phishingDomain: "chase-online-banking.com", legitimateDomain: "chase.com" },
  { phishingDomain: "facebook-account-security.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "amazon-support.co.uk", legitimateDomain: "amazon.co.uk" },
  { phishingDomain: "paypal-login.co.uk", legitimateDomain: "paypal.co.uk" },
  { phishingDomain: "microsoft-account.com.br", legitimateDomain: "microsoft.com.br" },
  { phishingDomain: "apple-security.com.br", legitimateDomain: "apple.com.br" },
  { phishingDomain: "services-jpmorganverify.hihi.com", legitimateDomain: "jpmorgan.com" },
  { phishingDomain: "netflix-billing.co.uk", legitimateDomain: "netflix.co.uk" },
  { phishingDomain: "google-verify.com.br", legitimateDomain: "google.com.br" },
  { phishingDomain: "chase-online.co.uk", legitimateDomain: "chase.co.uk" },
  { phishingDomain: "facebook-login.com.br", legitimateDomain: "facebook.com.br" },
  { phishingDomain: "paypalsupportlogin.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazonaccountverification.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "microsoftsecurelogin.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "applesupportverification.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflixpaymentupdate.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "googleaccountrecovery.com", legitimateDomain: "google.com" },
  { phishingDomain: "chaseonlinebanking.com", legitimateDomain: "chase.com" },
  { phishingDomain: "paypal-security.example.org", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazon-verification.example.org", legitimateDomain: "amazon.com" },
  { phishingDomain: "apple-support.example.org", legitimateDomain: "apple.com" },
  { phishingDomain: "microsoft-login.example.org", legitimateDomain: "microsoft.com" },
  { phishingDomain: "chase-alerts.example.org", legitimateDomain: "chase.com" },
  { phishingDomain: "dhl-tracking.example.org", legitimateDomain: "dhl.com" },
  { phishingDomain: "netflix-payments.example.org", legitimateDomain: "netflix.com" },
  { phishingDomain: "google-recovery.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "googlerecovery.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "facebookaccountsecurity.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "supportloginpaypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "accountverificationamazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "secureloginmicrosoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "supportverificationapple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "paymentupdatenetflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "accountrecoverygoogle.com", legitimateDomain: "google.com" },
  { phishingDomain: "onlinebankingchase.com", legitimateDomain: "chase.com" },
  { phishingDomain: "accountsecurityfacebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "paypal-support-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazon-account-verification.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "microsoft-secure-login.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-support-verification.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-payment-update.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "google-account-recovery.com", legitimateDomain: "google.com" },
  { phishingDomain: "chase-online-banking.com", legitimateDomain: "chase.com" },
  { phishingDomain: "facebook-account-security.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "support-login-paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "account-verification-amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "secure-login-microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "support-verification-apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "payment-update-netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "account-recovery-google.com", legitimateDomain: "google.com" },
  { phishingDomain: "online-banking-chase.com", legitimateDomain: "chase.com" },
  { phishingDomain: "account-security-facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "paypal-suppоrt.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-lоgin.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-verіfy.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "amazon-аccount.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "google-сenter.com", legitimateDomain: "google.com" },
  { phishingDomain: "google-dосs.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsõft-сode.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "facebook-аds.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "paypal-раyment.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "apple-sесure.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflix-bіlling.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "amazón-dеlivery.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-wаllet.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-рortal.com", legitimateDomain: "google.com" },
  { phishingDomain: "microsoft-sеrvice.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "apple-updаte.com", legitimateDomain: "apple.com" },
  { phishingDomain: "google-mарs.com", legitimateDomain: "google.com" },
  { phishingDomain: "g00gle-mарs.com", legitimateDomain: "google.com" },
  { phishingDomain: "аmаzon-аds.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "аmаz0n-аds.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "аmаz0n-support.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "acc0unt-security-chase.com", legitimateDomain: "chase.com" },
  { phishingDomain: "faceb00k-аds.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "helpadsmicr0s0ftsecurelogin.com", legitimateDomain: "microsoft.com" }
];

for (const { phishingDomain, legitimateDomain } of combosquattingExamples) {
  test(`${phishingDomain} alerts and lists ${legitimateDomain} as an impersonation target`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.verdict === "likely-impersonation" || result.verdict === "possible-impersonation",
      `Expected an impersonation alert for ${phishingDomain}, got ${result.verdict}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in the impersonated domains for ${phishingDomain}; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const nonCombosquattingExamples = [
  { phishingDomain: "amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "amazonaws.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "amazonsupporter.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "amazon.co.uk", legitimateDomain: "amazon.com" },
  { phishingDomain: "support.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "login.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "support.paypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "account.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "support.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "help.netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "mail.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "secure.chase.com", legitimateDomain: "chase.com" },
  { phishingDomain: "business.facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "notpaypal.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "superamazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "microsofted.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "appletree.com", legitimateDomain: "apple.com" },
  { phishingDomain: "netflixer.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "googleplex.com", legitimateDomain: "google.com" },
  { phishingDomain: "google-recoveryish.example.org", legitimateDomain: "google.com" },
  { phishingDomain: "chaseable.com", legitimateDomain: "chase.com" },
  { phishingDomain: "facebooking.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "www.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "accounts.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "mail.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "drive.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "docs.google.com", legitimateDomain: "google.com" },
  { phishingDomain: "www.youtube.com", legitimateDomain: "youtube.com" },
  { phishingDomain: "music.youtube.com", legitimateDomain: "youtube.com" },
  { phishingDomain: "www.facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "m.facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "business.facebook.com", legitimateDomain: "facebook.com" },
  { phishingDomain: "www.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "aws.amazon.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "www.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "login.microsoftonline.com", legitimateDomain: "microsoftonline.com" },
  { phishingDomain: "outlook.office.com", legitimateDomain: "office.com" },
  { phishingDomain: "teams.microsoft.com", legitimateDomain: "microsoft.com" },
  { phishingDomain: "www.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "support.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "developer.apple.com", legitimateDomain: "apple.com" },
  { phishingDomain: "www.netflix.com", legitimateDomain: "netflix.com" },
  { phishingDomain: "www.linkedin.com", legitimateDomain: "linkedin.com" },
  { phishingDomain: "www.reddit.com", legitimateDomain: "reddit.com" },
  { phishingDomain: "old.reddit.com", legitimateDomain: "reddit.com" },
  { phishingDomain: "en.wikipedia.org", legitimateDomain: "wikipedia.org" },
  { phishingDomain: "www.wikipedia.org", legitimateDomain: "wikipedia.org" }
];

for (const { phishingDomain, legitimateDomain } of nonCombosquattingExamples) {
  test(`${phishingDomain} is not classified as combosquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);
    assert.deepEqual(result.combosquattingMatches, []);
  });
}

const comboAndLevelSquattingExamples = [
  { phishingDomain: "amazon-support.login.attacker.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "paypal-secure.account.attacker.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "google-recovery.verify.attacker.com", legitimateDomain: "google.com" }
];

for (const { phishingDomain, legitimateDomain } of comboAndLevelSquattingExamples) {
  test(`${phishingDomain} is flagged as combosquatting or levelsquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.combosquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.levelsquattingMatches.some((match) => match.domain === legitimateDomain),
      `Expected a combosquatting or levelsquatting match for ${legitimateDomain}; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, levelsquatting=${JSON.stringify(result.levelsquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const comboAndTypoSquattingExamples = [
  { phishingDomain: "paypa1-login.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazom-support.com", legitimateDomain: "amazon.com" }
];

for (const { phishingDomain, legitimateDomain } of comboAndTypoSquattingExamples) {
  test(`${phishingDomain} is flagged as combosquatting or typosquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.combosquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.typosquattingMatches.some((match) => match.domain === legitimateDomain),
      `Expected a combosquatting or typosquatting match for ${legitimateDomain}; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const comboAndHomographSquattingExamples = [
  { phishingDomain: "аррle-support.com", legitimateDomain: "apple.com" },
  { phishingDomain: "раypal-login.com", legitimateDomain: "paypal.com" }
];

for (const { phishingDomain, legitimateDomain } of comboAndHomographSquattingExamples) {
  test(`${phishingDomain} is flagged as combosquatting or homographsquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.combosquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.homographsquattingMatches.includes(legitimateDomain),
      `Expected a combosquatting or homographsquatting match for ${legitimateDomain}; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, homographsquatting=${JSON.stringify(result.homographsquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const levelAndHomographSquattingExamples = [
  { phishingDomain: "аррle.attacker.com", legitimateDomain: "apple.com" },
  { phishingDomain: "раypal.attacker.com", legitimateDomain: "paypal.com" }
];

for (const { phishingDomain, legitimateDomain } of levelAndHomographSquattingExamples) {
  test(`${phishingDomain} is flagged as levelsquatting or homographsquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.levelsquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.homographsquattingMatches.includes(legitimateDomain),
      `Expected a levelsquatting or homographsquatting match for ${legitimateDomain}; got levelsquatting=${JSON.stringify(result.levelsquattingMatches)}, homographsquatting=${JSON.stringify(result.homographsquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

test("аррle-support.attacker.com is flagged as combo, level, or homograph squatting against apple.com", async () => {
  const result = await detect("аррle-support.attacker.com", ["apple.com"]);

  assert.ok(
    result.combosquattingMatches.some((match) => match.domain === "apple.com") ||
      result.levelsquattingMatches.some((match) => match.domain === "apple.com") ||
      result.homographsquattingMatches.includes("apple.com"),
    `Expected a combosquatting, levelsquatting, or homographsquatting match for apple.com; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, levelsquatting=${JSON.stringify(result.levelsquattingMatches)}, homographsquatting=${JSON.stringify(result.homographsquattingMatches)}`
  );
  assert.ok(
    result.impersonatedDomains.includes("apple.com"),
    `Expected apple.com in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
  );
});

test("арnazon-support.com is flagged as combo, typo, or homograph squatting against amazon.com", async () => {
  const result = await detect("арnazon-support.com", ["amazon.com"]);

  assert.ok(
    result.combosquattingMatches.some((match) => match.domain === "amazon.com") ||
      result.typosquattingMatches.some((match) => match.domain === "amazon.com") ||
      result.homographsquattingMatches.includes("amazon.com"),
    `Expected a combosquatting, typosquatting, or homographsquatting match for amazon.com; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}, homographsquatting=${JSON.stringify(result.homographsquattingMatches)}`
  );
  assert.ok(
    result.impersonatedDomains.includes("amazon.com"),
    `Expected amazon.com in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
  );
});

test("amazom-support.attacker.com is flagged as combo, typo, or level squatting against amazon.com", async () => {
  const result = await detect("amazom-support.attacker.com", ["amazon.com"]);

  assert.ok(
    result.combosquattingMatches.some((match) => match.domain === "amazon.com") ||
      result.typosquattingMatches.some((match) => match.domain === "amazon.com") ||
      result.levelsquattingMatches.some((match) => match.domain === "amazon.com"),
    `Expected a combosquatting, typosquatting, or levelsquatting match for amazon.com; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}, levelsquatting=${JSON.stringify(result.levelsquattingMatches)}`
  );
  assert.ok(
    result.impersonatedDomains.includes("amazon.com"),
    `Expected amazon.com in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
  );
});

test("раypa1.attacker.com is flagged as homograph, typo, or level squatting against paypal.com", async () => {
  const result = await detect("раypa1.attacker.com", ["paypal.com"]);

  assert.ok(
    result.homographsquattingMatches.includes("paypal.com") ||
      result.typosquattingMatches.some((match) => match.domain === "paypal.com") ||
      result.levelsquattingMatches.some((match) => match.domain === "paypal.com"),
    `Expected a homographsquatting, typosquatting, or levelsquatting match for paypal.com; got homographsquatting=${JSON.stringify(result.homographsquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}, levelsquatting=${JSON.stringify(result.levelsquattingMatches)}`
  );
  assert.ok(
    result.impersonatedDomains.includes("paypal.com"),
    `Expected paypal.com in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
  );
});

const comboTypoLevelAndHomographSquattingExamples = [
  { phishingDomain: "арnazon-support.attacker.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "раypa1-login.attacker.com", legitimateDomain: "paypal.com" },
  { phishingDomain: "gооgle-recovery.attacker.com", legitimateDomain: "google.com" }
];

for (const { phishingDomain, legitimateDomain } of comboTypoLevelAndHomographSquattingExamples) {
  test(`${phishingDomain} is flagged as at least one squatting type against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.combosquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.typosquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.levelsquattingMatches.some((match) => match.domain === legitimateDomain) ||
        result.homographsquattingMatches.includes(legitimateDomain),
      `Expected at least one squatting match for ${legitimateDomain}; got combosquatting=${JSON.stringify(result.combosquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}, levelsquatting=${JSON.stringify(result.levelsquattingMatches)}, homographsquatting=${JSON.stringify(result.homographsquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

const typoAndHomographSquattingExamples = [
  { phishingDomain: "amazоm.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "amazоn.co", legitimateDomain: "amazon.com" },
  { phishingDomain: "аmazom.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "аmazоm.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "gооgle.co", legitimateDomain: "google.com" },
  { phishingDomain: "gоogle.co", legitimateDomain: "google.com" },
  { phishingDomain: "раypal.co", legitimateDomain: "paypal.com" },
  { phishingDomain: "amazоr.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "аmazоo.com", legitimateDomain: "amazon.com" },
  { phishingDomain: "gоoglr.com", legitimateDomain: "google.com" },
  { phishingDomain: "раypаl.co", legitimateDomain: "paypal.com" },
  { phishingDomain: "арple.co", legitimateDomain: "apple.com" },
  { phishingDomain: "micrоsоft.co", legitimateDomain: "microsoft.com" }
];

for (const { phishingDomain, legitimateDomain } of typoAndHomographSquattingExamples) {
  test(`${phishingDomain} is flagged as either homographsquatting or typosquatting against ${legitimateDomain}`, async () => {
    const result = await detect(phishingDomain, [legitimateDomain]);

    assert.ok(
      result.homographsquattingMatches.includes(legitimateDomain) ||
        result.typosquattingMatches.some((match) => match.domain === legitimateDomain),
      `Expected a homographsquatting or typosquatting match for ${legitimateDomain}; got homographsquatting=${JSON.stringify(result.homographsquattingMatches)}, typosquatting=${JSON.stringify(result.typosquattingMatches)}`
    );
    assert.ok(
      result.impersonatedDomains.includes(legitimateDomain),
      `Expected ${legitimateDomain} in impersonatedDomains; got ${JSON.stringify(result.impersonatedDomains)}`
    );
  });
}

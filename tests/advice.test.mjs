// The shared "See why" / banner advice (src/shared/advice.js), with real reasons from score.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadClassicScript } from "./classic-script.mjs";

const Advice = loadClassicScript("src/shared/advice.js", "PhishiAdvice"); // as popup.html loads it
const { scoreEmail } = await import("../src/scoring/score.js");
const { levelOf } = await import("../src/scoring/levels.js");

const email = ({ text = "Lunch tomorrow at noon?", subject = "Lunch", from = "Amy <amy@example.com>", auth = "pass", links = [] } = {}) => {
  const [, name, address] = from.match(/^(.*?)\s*<(.+)>$/);
  return {
    from: { name, address, domain: address.split("@")[1] }, replyTo: null,
    auth: { spf: auth, dkim: auth, dmarc: auth }, subject, text, html: "", links, attachments: [], labelIds: ["INBOX"],
  };
};
const known = { priorMessagesFromSender: 4 };

test("every signal score.js can raise has its own explanation", () => {
  const src = readFileSync(new URL("../src/scoring/score.js", import.meta.url), "utf8");
  const ids = new Set([...src.matchAll(/\b(?:add|linkFlag)\(\s*"(\w+)"/g), ...src.matchAll(/\bid: "(\w+)"/g)].map((m) => m[1]));
  ids.delete("classifier"); // the model score, not an observed sign
  assert.ok(ids.size >= 25, `found ${ids.size} ids`);
  for (const id of ids) {
    const entry = Advice.SIGNALS[id];
    assert.ok(entry, `missing advice for ${id}`);
    assert.ok(entry.every((line) => typeof line === "string" && line.length > 5), id);
  }
});

test("urgency reads as: what was noticed, why it matters, one next step", () => {
  const scored = scoreEmail(email({ text: "Please reply as soon as possible." }), known);
  const [signal] = Advice.signalsOf(scored.reasons);
  assert.deepEqual(
    [signal.noticed, signal.why, signal.next],
    ["This email pressures you to act quickly.", "Urgency can make people skip verification.", "Confirm the request through a contact or website you already know."],
  );
});

test("low score with an observed sign: the sign is explained (and the level stays low)", () => {
  const scored = scoreEmail(email({ text: "Please reply as soon as possible." }), known);
  assert.ok(scored.score < 30 && levelOf(scored.score).name === "low", `rules score ${scored.score}`);
  const signals = Advice.signalsOf(scored.reasons);
  assert.deepEqual(signals.map((s) => s.id), ["urgency"]);
  assert.equal(Advice.nextStep(signals), "Confirm the request through a contact or website you already know.");
});

test("no observed signs: nothing to explain, the general step and the no-sign line for a model warning", () => {
  const scored = scoreEmail(email(), known);
  assert.deepEqual(Advice.signalsOf(scored.reasons), []);
  assert.equal(Advice.nextStep([]), Advice.GENERAL);
  assert.match(Advice.NO_SIGNALS, /did not notice a specific warning sign/);
});

test("the model score is never listed as an observed sign", () => {
  const scored = scoreEmail(email(), { ...known, classifierProb: 0.9 });
  assert.ok(scored.reasons.some((r) => r.category === "model"), "score.js adds its model reason");
  assert.deepEqual(Advice.signalsOf(scored.reasons), []);
});

test("concrete evidence (domains, addresses) is shown for sender/link signs, shortened", () => {
  const scored = scoreEmail(email({ from: "PayPal <alerts@paypa1-secure.com>", auth: "fail", links: [{ href: "http://paypa1.com/login", text: "paypal.com" }] }));
  const byId = Object.fromEntries(Advice.signalsOf(scored.reasons).map((s) => [s.id, s]));
  assert.match(byId.linkTextMismatch.evidence, /paypal\.com/);
  assert.equal(byId.dmarcFail.evidence, null, "authentication signs have no extra evidence line");
  const long = Advice.explain({ id: "replyToMismatch", category: "sender", detail: "x".repeat(300) });
  assert.ok(long.evidence.length <= 120 && long.evidence.endsWith("…"));
});

test("one next step: the most harmful action wins, then the strongest sign's own step", () => {
  assert.equal(Advice.nextStep([{ id: "urgency" }, { id: "credentialRequest" }]), Advice.SIGNALS.credentialRequest[2]);
  assert.equal(Advice.nextStep([{ id: "threat" }, { id: "urgency" }]), Advice.SIGNALS.threat[2]);
  assert.equal(Advice.explain({ id: "somethingNew", category: "content", title: "New sign", detail: "Why." }).next, Advice.GENERAL);
});

test("the popup and the banner take their advice from the shared file only", () => {
  for (const file of ["../src/popup/popup.js", "../src/content/banner.js"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const [, , next] of Object.values(Advice.SIGNALS)) assert.ok(!src.includes(next), `${file} repeats "${next}"`);
    assert.ok(src.includes("PhishiAdvice"), file);
  }
  const html = readFileSync(new URL("../src/popup/popup.html", import.meta.url), "utf8");
  assert.ok(html.indexOf("../shared/advice.js") < html.indexOf("popup.js"), "popup.html loads advice.js first");
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const js = manifest.content_scripts[0].js;
  assert.ok(js.indexOf("src/shared/advice.js") < js.indexOf("src/content/banner.js"), "content scripts load advice.js first");
});

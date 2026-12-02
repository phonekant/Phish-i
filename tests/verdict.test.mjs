// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { emailVerdict, buildAnalysis, MODEL_LABELS } from "../src/scoring/verdict.js";
import { scoreEmail } from "../src/scoring/score.js";

const THRESHOLD = 65; // classifier/releases/tiny-hashed-links-v1/assets/manifest.json
const model = (score) => ({ score, threshold: THRESHOLD, modelId: "tiny-hashed-links-v1" });

// A phishy-looking email so the rules score is clearly non-zero.
const email = {
  from: { name: "PayPal Security", address: "alerts@paypa1-secure.com", domain: "paypa1-secure.com" },
  replyTo: { address: "help@other-domain.net", domain: "other-domain.net" },
  subject: "Urgent: verify your account",
  text: "Dear customer, verify your account password immediately or it will be suspended.",
  html: "",
  links: [{ href: "http://192.168.0.1/login", text: "https://paypal.com" }],
  attachments: [],
  labelIds: ["INBOX"],
  auth: { spf: "fail", dkim: "none", dmarc: "fail" },
};

test("model score 64: no warning (below threshold 65)", () => {
  const v = emailVerdict(model(64));
  assert.equal(v.available, true);
  assert.equal(v.warning, false);
  assert.equal(v.label, MODEL_LABELS.clear);
});

test("model score 65: warning (score >= threshold)", () => {
  const v = emailVerdict(model(65));
  assert.equal(v.warning, true);
  assert.equal(v.label, MODEL_LABELS.warning);
});

test("model score 66: warning", () => {
  assert.equal(emailVerdict(model(66)).warning, true);
});

test("the verdict uses the classifier's own threshold value", () => {
  assert.equal(emailVerdict({ score: 70, threshold: 80 }).warning, false);
  assert.equal(emailVerdict(model(65)).threshold, 65);
});

test("classifier missing: explicitly unavailable, no substitute verdict", () => {
  for (const missing of [null, undefined, {}, { score: 70 }]) {
    const v = emailVerdict(missing);
    assert.equal(v.available, false);
    assert.equal(v.warning, undefined);
    assert.equal(v.score, undefined);
    assert.equal(v.label, MODEL_LABELS.unavailable);
  }
});

test("rules-only score is unchanged by the classifier (present, missing, or at the boundary)", () => {
  const expected = scoreEmail(email, { priorMessagesFromSender: 0 });
  assert.ok(expected.score > 0);
  for (const classifier of [null, model(1), model(64), model(65), model(100)]) {
    const a = buildAnalysis(email, { priorMessagesFromSender: 0, classifier, classifierError: "x" });
    assert.deepEqual(a.rules, expected);
  }
});

test("classifier missing: error is reported and the rules score is not used as the verdict", () => {
  const a = buildAnalysis(email, { priorMessagesFromSender: 0, classifier: null, classifierError: "worker failed" });
  assert.equal(a.model.available, false);
  assert.equal(a.classifierError, "worker failed");
  assert.ok(!("score" in a.model));
});

test("the stored model result has no probability field", () => {
  const a = buildAnalysis(email, { classifier: { ...model(80), probability: 0.97 } });
  assert.ok(!("probability" in a.model));
});

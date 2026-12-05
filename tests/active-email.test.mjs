// The open-email logic (src/content/active-email.js) without a browser. Scans are deferred promises,
// so each test decides exactly when every scan finishes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { routeOf, ActiveEmail } = createRequire(import.meta.url)("../src/content/active-email.js");

const T1 = "FMfcgzQXJWDsKmVhtRxDqBzzNlbzVwWn";
const T2 = "FMfcgzQXJWDsKmVhtRxDqBzzNlbzVwXp";
const tick = () => new Promise((r) => setImmediate(r));

function harness() {
  const scans = []; // { id, resolve, reject }
  const reports = [];
  const active = new ActiveEmail({
    scan: (id) => new Promise((resolve, reject) => scans.push({ id, resolve, reject })),
    report: (s) => reports.push(s),
  });
  const last = () => reports.at(-1);
  const scanOf = (id) => scans.filter((s) => s.id === id);
  return { active, scans, reports, last, scanOf };
}
const model = (score) => ({ ok: true, data: { risk: { score, source: "model" }, epoch: 1 } });
const rules = (score) => ({ ok: true, data: { risk: { score, source: "rules" }, epoch: 1 } });

test("routes: conversations end in a thread token, list views don't", () => {
  for (const hash of [`#inbox/${T1}`, `#label/Work/${T1}`, `#search/invoice/${T1}`, "#sent/18c2f0a1b2c3d4e5", `#inbox/${T1}?compose=new`, `#category/promotions/${T1}`]) {
    assert.equal(routeOf(hash).conversation, true, hash);
  }
  for (const hash of ["", "#inbox", "#inbox/p2", "#category/promotions", "#label/Work", "#search/invoice", "#settings/general", "#inbox?compose=new", `#${T1}`]) {
    assert.equal(routeOf(hash).conversation, false, hash);
  }
  assert.equal(routeOf(`#inbox/${T1}?compose=new`).key, routeOf(`#inbox/${T1}`).key, "a compose window is the same route");
});

test("opening an email: pending, then the model result", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  assert.deepEqual(h.last(), { state: "pending", messageId: "a" });
  h.scans[0].resolve(model(80));
  await tick();
  assert.equal(h.last().state, "result");
  assert.equal(h.last().risk.score, 80);
});

test("race 1: rapid A -> B with A's scan finishing last: only B's result is reported", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["a"] }); // URL first, A still drawn
  assert.deepEqual(h.last(), { state: "pending", messageId: null }, "A's score cleared at once");
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["b"] });
  assert.deepEqual(h.last(), { state: "pending", messageId: "b" });
  h.scanOf("b")[0].resolve(model(20));
  await tick();
  h.scanOf("a")[0].resolve(model(80)); // forced to finish after B's
  await tick();
  assert.equal(h.last().messageId, "b");
  assert.equal(h.last().risk.score, 20);
  assert.ok(!h.reports.some((r) => r.messageId === "a" && r.state === "result"), "A's late result never reported");
});

test("flagged (80) -> low (20) via Gmail's arrows: A never becomes active again while it lingers", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.scanOf("a")[0].resolve(model(80));
  await tick();
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["a"] });          // URL changed, old view still there
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["a", "b"] });     // both drawn for a moment
  assert.equal(h.last().messageId, "b");
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["b"] });
  h.scanOf("b")[0].resolve(model(20));
  await tick();
  assert.equal(h.scanOf("a").length, 1, "A not scanned again");
  assert.equal(h.last().risk.score, 20);
});

test("a new email already drawn when the URL changes is still analyzed", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  // Between two checks Gmail drew B (A hidden) and then changed the URL.
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["b"] });
  assert.deepEqual(h.last(), { state: "pending", messageId: "b" });
  assert.equal(h.scanOf("b").length, 1);
});

test("race 2: A -> inbox while A's scan is pending: stays cleared after A finishes", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.active.update({ hash: "#inbox", visibleIds: [] });
  assert.deepEqual(h.last(), { state: "none", messageId: null });
  h.scanOf("a")[0].resolve(model(80));
  await tick();
  assert.deepEqual(h.last(), { state: "none", messageId: null });
});

test("race 3/4: settings change mid-scan: the old reply is ignored and the email is checked again", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.active.recheck(); // protection off
  h.scans[1].resolve({ ok: true, data: { off: true } });
  await tick();
  assert.equal(h.last().state, "off");
  h.active.recheck(); // protection on again
  h.scans[0].resolve(model(80)); // the first scan finishes last
  await tick();
  assert.equal(h.last().state, "pending", "old result not restored");
  h.scans[2].resolve(model(33));
  await tick();
  assert.equal(h.last().risk.score, 33);
  assert.equal(h.scanOf("a").length, 3);
});

test("a scan the worker dropped as stale is retried", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.scans[0].resolve({ ok: true, data: { stale: true } });
  await tick();
  assert.equal(h.scans.length, 2);
  h.scans[1].resolve(model(10));
  await tick();
  assert.equal(h.last().state, "result");
});

test("states: unavailable (rules-only), signed out, error, thrown error", async () => {
  const cases = [[rules(70), "unavailable"], [{ ok: false, notSignedIn: true }, "signedOut"], [{ ok: false, error: "boom" }, "error"], [{ ok: true, data: {} }, "error"]];
  for (const [reply, state] of cases) {
    const h = harness();
    h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
    h.scans[0].resolve(reply);
    await tick();
    assert.equal(h.last().state, state, JSON.stringify(reply));
  }
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.scans[0].reject(new Error("Extension context invalidated."));
  await tick();
  assert.equal(h.last().state, "error");
});

test("race 5: model unavailable, then reopened: the second open scans again", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.scans[0].resolve(rules(70));
  await tick();
  h.active.update({ hash: "#inbox", visibleIds: [] });
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  assert.equal(h.scanOf("a").length, 2);
  h.scans[1].resolve(model(70));
  await tick();
  assert.equal(h.last().state, "result");
});

test("thread with replies: the newest visible message is scored, re-renders don't re-scan", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["m1", "m2", "m3"] });
  assert.deepEqual(h.scans.map((s) => s.id), ["m3"]);
  h.scans[0].resolve(model(15));
  await tick();
  const before = h.reports.length;
  for (let i = 0; i < 5; i++) h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["m1", "m2", "m3"] });
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["m3"] }); // older messages collapsed
  assert.equal(h.scans.length, 1);
  assert.equal(h.reports.length, before, "no new reports");
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["m1", "m2", "m3", "m4"] }); // a reply arrives
  assert.deepEqual(h.scans.map((s) => s.id), ["m3", "m4"]);
});

test("A -> inbox -> straight back to A before Gmail redrew: A is checked again (not stuck pending)", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.scans[0].resolve(model(30));
  await tick();
  h.active.update({ hash: "#inbox", visibleIds: ["a"] });        // URL changed, A still drawn
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });  // back to A, list never drawn
  assert.deepEqual(h.last(), { state: "pending", messageId: "a" });
  h.scans[1].resolve(model(30));
  await tick();
  assert.equal(h.last().state, "result");
});

test("A -> B -> A, with A drawn the whole time: A is not taken for B", async () => {
  const h = harness();
  h.active.update({ hash: `#inbox/${T1}`, visibleIds: ["a"] });
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["a"] });
  h.active.update({ hash: `#inbox/${T2}`, visibleIds: ["a"] });
  assert.deepEqual(h.last(), { state: "pending", messageId: null });
  assert.equal(h.scanOf("a").length, 1);
});

test("reports are de-duplicated", async () => {
  const h = harness();
  for (let i = 0; i < 3; i++) h.active.update({ hash: "#inbox", visibleIds: [] });
  assert.equal(h.reports.length, 1);
});

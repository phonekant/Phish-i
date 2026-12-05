#!/usr/bin/env node
// Browser check: the score follows the open email, in real Chromium, on a mock Gmail page.
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
// Usage: node scripts/e2e-open-email.cjs   (screenshots go to the OS temp folder)
//
// What is real: the extension (worker, content scripts, popup), Chrome's badge/icon, messaging and
// storage. What is faked inside the worker: the OAuth token, the Gmail API (self.fetch) and the
// classifier reply (chrome.runtime.sendMessage for phishi:classifyLocal), so scores are chosen.
//
// How timing is forced: the fake Gmail API holds the FIRST fetch of a chosen message until the test
// releases it (a promise "gate" in the worker). The slow scan therefore cannot finish until the test
// has seen the later state; then the test releases it and checks that nothing changes.
const path = require("path");
const fs = require("fs");
const os = require("os");
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }

const EXT = path.resolve(__dirname, "..");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "phishi-e2e-"));
const results = [];
const ok = (name, pass, detail = "") => { results.push(pass); console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tok = (n) => `FMfcgzQXJWDsKmVhtRxDqBzzNlbz${String(n).padStart(4, "0")}`;
const id = (n) => `18c00000000${String(n).padStart(5, "0")}`;
// conversation token -> message ids, oldest first
const THREADS = { [tok(1)]: [id(1)], [tok(2)]: [id(2)], [tok(3)]: [id(3)], [tok(4)]: [id(4)], [tok(5)]: [id(5)], [tok(6)]: [id(6)], [tok(7)]: [id(71), id(72), id(73)], [tok(8)]: [id(8)], [tok(9)]: [id(9)] };

// Mock Gmail: the hash changes first, the view is drawn RENDER_DELAY ms later (like Gmail).
const GMAIL_HTML = `<!doctype html><html><head><title>Mock Gmail</title></head><body><div id="app"></div><script>
  const THREADS = ${JSON.stringify(THREADS)};
  window.RENDER_DELAY = 400;
  function draw() {
    const [, token] = location.hash.slice(1).split("/");
    const app = document.getElementById("app");
    const view = document.createElement("div");
    if (token && THREADS[token]) {
      view.className = "conversation";
      for (const mid of THREADS[token]) {
        const m = document.createElement("div");
        m.setAttribute("data-legacy-message-id", mid);
        m.textContent = "message " + mid;
        view.append(m);
      }
    } else {
      view.className = "list";
      for (const t of Object.keys(THREADS)) { const row = document.createElement("div"); row.setAttribute("data-legacy-thread-id", t); row.textContent = "row " + t; view.append(row); }
    }
    app.replaceChildren(view);
  }
  window.rerender = draw;
  addEventListener("hashchange", () => setTimeout(draw, window.RENDER_DELAY));
  draw();
</script></body></html>`;

// Installed in the service worker.
function installFakes() {
  const b64url = (t) => btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  self.T = { gates: {}, fetches: {}, analyze: [], scores: {}, classifier: "model", fail: {}, icons: {} };
  chrome.identity.getAuthToken = async () => ({ token: "fake-token" });
  const realFetch = self.fetch.bind(self);
  self.fetch = async (url, init) => {
    url = String(url);
    if (!url.startsWith("https://gmail.googleapis.com/")) return realFetch(url, init);
    const m = url.match(/\/messages\/([^?]+)\?format=full/);
    if (!m) return new Response(JSON.stringify({ messages: [] }), { status: 200 });
    const mid = decodeURIComponent(m[1]);
    T.fetches[mid] = (T.fetches[mid] ?? 0) + 1;
    const gate = T.gates[mid];
    if (gate && !gate.used) { gate.used = true; await gate.promise; }
    if (T.fail[mid]) return new Response("backend error", { status: 500 });
    return new Response(JSON.stringify({
      id: mid, threadId: "t" + mid, labelIds: ["INBOX"],
      payload: { mimeType: "text/plain", headers: [{ name: "From", value: "Sender <s@example.com>" }, { name: "Subject", value: "S-" + mid }],
        body: { data: b64url("Hello, see you at noon.") } },
    }), { status: 200 });
  };
  const realSend = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = async (msg, ...rest) => {
    if (msg?.type !== "phishi:classifyLocal") return realSend(msg, ...rest);
    if (T.classifier === "throw") throw new Error("Could not establish connection. Receiving end does not exist.");
    const score = T.scores[msg.email.subject.slice(2)] ?? 10;
    return { ok: true, data: { score, threshold: 65, warning: score >= 65, probability: score / 100, modelId: "fake" } };
  };
  const realIcon = chrome.action.setIcon.bind(chrome.action);
  chrome.action.setIcon = (details) => { T.icons[details.tabId ?? "default"] = details.path?.[16]; return realIcon(details); };
  chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === "phishi:analyzeEmail") T.analyze.push(msg.messageId); return false; });
}

(async () => {
  const userDataDir = fs.mkdtempSync(path.join(OUT, "profile-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium", headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await context.route("https://mail.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: GMAIL_HTML }));
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  const errors = [];
  sw.on("console", (m) => m.type() === "error" && errors.push("sw: " + m.text()));
  await sw.evaluate(installFakes);

  const gmail = await context.newPage();
  gmail.on("pageerror", (e) => errors.push("gmail: " + e.message));
  gmail.on("console", (m) => m.type() === "error" && errors.push("gmail: " + m.text()));
  await gmail.goto("https://mail.google.com/mail/u/0/#inbox");
  await gmail.bringToFront();
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://mail.google.com/*" }))[0].id);

  const [popup] = await Promise.all([
    context.waitForEvent("page"),
    sw.evaluate((url) => chrome.tabs.create({ url, active: false }), `chrome-extension://${extId}/src/popup/popup.html`),
  ]);
  popup.on("pageerror", (e) => errors.push("popup: " + e.message));
  popup.on("console", (m) => m.type() === "error" && errors.push("popup: " + m.text()));
  await popup.waitForSelector("#view .verdict");

  // ---- helpers ----
  const T = () => sw.evaluate(() => self.T);
  const set = (fn, arg) => sw.evaluate(fn, arg);
  const gate = (mid) => set((mid) => { let release; const promise = new Promise((r) => (release = r)); T.gates[mid] = { promise, release }; }, mid);
  const release = (mid) => set((mid) => T.gates[mid].release(), mid);
  const settings = (s) => set((s) => chrome.storage.local.set({ phishiSettings: { enabled: true, email: true, website: true, trackers: true, ...s } }), s);
  const open = (hash) => gmail.evaluate((h) => { location.hash = h; }, hash);
  const view = async () => {
    const [badge, t, p] = await Promise.all([
      sw.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), tabId),
      T(),
      popup.evaluate(() => ({
        headline: document.querySelector("#view [data-headline]")?.textContent ?? null,
        mood: document.querySelector("#view .scene")?.dataset.mood ?? null,
        score: document.querySelector("#view .gauge")?.style.getPropertyValue("--score") || null,
        note: document.querySelector("#view [data-note]:not([hidden])")?.textContent ?? null,
      })),
    ]);
    const state = await sw.evaluate(async (tabId) => (await chrome.storage.session.get("phishiEmailByTab")).phishiEmailByTab?.[tabId] ?? null, tabId);
    return { badge, fish: t.icons[tabId]?.match(/fish-(\w+)-16/)?.[1] ?? null, ...p, state: state?.state ?? null, stateId: state?.messageId ?? null };
  };
  const waitFor = async (pred, label, timeout = 8000) => {
    const end = Date.now() + timeout;
    let v;
    while (Date.now() < end) { v = await view(); if (pred(v)) return v; await sleep(100); }
    throw new Error(`timed out waiting for ${label}: ${JSON.stringify(v)}`);
  };
  const toInbox = async () => { await open("#inbox"); await waitFor((v) => v.state === "none" && v.badge === "", "inbox"); };
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, e.message); } };

  await waitFor((v) => v.headline === "Open an email to check it" && v.badge === "", "inbox start");

  // 0. Opening an email: checking -> score.
  await step("open an email: popup shows checking, then the score; badge and fish follow", async () => {
    await set((a) => { T.scores[a] = 80; }, id(8));
    await gate(id(8));
    await open(`#inbox/${tok(8)}`);
    const pending = await waitFor((v) => v.state === "pending" && v.stateId === id(8), "pending");
    const pendingOk = pending.headline === "Checking this email…" && pending.badge === "";
    await release(id(8));
    const done = await waitFor((v) => v.state === "result", "result");
    ok("open an email: popup shows checking, then the score; badge and fish follow",
      pendingOk && done.badge === "80" && done.fish === "alarmed" && done.score === "80" && done.mood === "alarmed", JSON.stringify({ pending, done }));
    await gmail.screenshot({ path: path.join(OUT, "part1-gmail.png") });
    await popup.screenshot({ path: path.join(OUT, "part1-popup-danger.png") });
  });
  await toInbox();

  // 1. Rapid A -> B, A's scan finishing after B's.
  await step("race 1", async () => {
    await set(([a, b]) => { T.scores[a] = 85; T.scores[b] = 20; }, [id(1), id(2)]);
    await gate(id(1));
    await open(`#inbox/${tok(1)}`);
    await waitFor((v) => v.state === "pending" && v.stateId === id(1), "A pending");
    await open(`#inbox/${tok(2)}`);
    const b = await waitFor((v) => v.state === "result" && v.stateId === id(2), "B result");
    await release(id(1)); // A finishes now, after B
    await sleep(1500);
    const after = await view();
    const t = await T();
    ok("race 1: rapid A -> B, A's scan finishes after B's: only B's score in popup and badge",
      b.badge === "20" && after.badge === "20" && after.score === "20" && after.fish === "happy" && after.stateId === id(2) && t.fetches[id(1)] === 1,
      JSON.stringify({ b, after, fetchesA: t.fetches[id(1)] }));
  });
  await toInbox();

  // 2. A -> inbox while A's scan is pending.
  await step("race 2", async () => {
    await set((a) => { T.scores[a] = 90; }, id(3));
    await gate(id(3));
    await open(`#inbox/${tok(3)}`);
    await waitFor((v) => v.state === "pending" && v.stateId === id(3), "A pending");
    await toInbox();
    await release(id(3));
    await sleep(1500);
    const after = await view();
    ok("race 2: A -> inbox while A's scan is pending: the inbox stays cleared after A finishes",
      after.state === "none" && after.badge === "" && after.score === null && after.headline === "Open an email to check it", JSON.stringify(after));
  });

  // 3. Protection off mid-scan.
  await step("race 3", async () => {
    await set((a) => { T.scores[a] = 90; }, id(4));
    await gate(id(4));
    await open(`#inbox/${tok(4)}`);
    await waitFor((v) => v.state === "pending" && v.stateId === id(4), "pending");
    await settings({ enabled: false });
    const off = await waitFor((v) => v.mood === "asleep" && v.fish === "asleep" && v.badge === "", "asleep");
    await release(id(4));
    await sleep(1500);
    const after = await view();
    ok("race 3: protection off mid-scan: badge cleared, fish asleep, no score after the scan finishes",
      after.badge === "" && after.fish === "asleep" && after.mood === "asleep" && after.score === null && after.state !== "result",
      JSON.stringify({ off, after }));
    await popup.screenshot({ path: path.join(OUT, "part1-popup-off.png") });
  });
  await settings({});
  await toInbox();

  // 4. Protection off then on before the scan finishes.
  await step("race 4", async () => {
    await set((a) => { T.scores[a] = 20; }, id(5));
    await gate(id(5));
    await open(`#inbox/${tok(5)}`);
    await waitFor((v) => v.state === "pending" && v.stateId === id(5), "pending");
    await settings({ enabled: false });
    await waitFor((v) => v.fish === "asleep", "asleep");
    await settings({});
    const recheck = await waitFor((v) => v.state === "result" && v.stateId === id(5), "re-checked result");
    await set((a) => { T.scores[a] = 95; }, id(5)); // the old scan would now report 95
    await release(id(5));
    await sleep(1500);
    const after = await view();
    const t = await T();
    ok("race 4: protection off then on before the scan finishes: email re-checked, old result not restored",
      t.fetches[id(5)] === 2 && recheck.badge === "20" && after.badge === "20" && after.score === "20" && after.fish === "happy",
      JSON.stringify({ fetches: t.fetches[id(5)], recheck, after }));
  });
  await toInbox();

  // 5. Model unavailable, then reopened with the model available.
  await step("race 5", async () => {
    await set((a) => { T.scores[a] = 30; T.classifier = "throw"; }, id(6));
    await open(`#inbox/${tok(6)}`);
    const first = await waitFor((v) => v.state === "unavailable", "unavailable");
    await popup.screenshot({ path: path.join(OUT, "part1-popup-rules-only.png") });
    await toInbox();
    await set(() => { T.classifier = "model"; });
    await open(`#inbox/${tok(6)}`);
    const second = await waitFor((v) => v.state === "result" && v.stateId === id(6), "model result");
    const t = await T();
    ok("race 5: model unavailable -> reopened with the model available: the second open runs the model",
      first.note === "The email model didn't run — this is a rules-only check." && ["happy", "wary"].includes(first.fish) && ["happy", "wary"].includes(first.mood) &&
      t.fetches[id(6)] === 2 && second.badge === "30" && second.note === null,
      JSON.stringify({ first, second, fetches: t.fetches[id(6)] }));
  });
  await toInbox();

  // 6. Analysis error.
  await step("race 6", async () => {
    await set((a) => { T.fail[a] = true; }, id(9));
    await open(`#inbox/${tok(9)}`);
    const err = await waitFor((v) => v.state === "error", "error");
    ok("race 6: analysis error: error state, no score, no badge number",
      err.headline === "Phish-i couldn't check this email" && err.score === null && err.badge === "", JSON.stringify(err));
    await popup.screenshot({ path: path.join(OUT, "part1-popup-error.png") });
  });
  await toInbox();

  // 7. Thread with replies.
  await step("race 7", async () => {
    await set((a) => { T.scores[a] = 40; T.analyze.length = 0; }, id(73));
    await open(`#inbox/${tok(7)}`);
    const done = await waitFor((v) => v.state === "result" && v.stateId === id(73), "thread result");
    for (let i = 0; i < 5; i++) { await gmail.evaluate(() => window.rerender()); await sleep(250); }
    await sleep(500);
    const t = await T();
    const after = await view();
    ok("race 7: thread with replies: the newest message is scored, no re-scan on re-render",
      JSON.stringify(t.analyze) === JSON.stringify([id(73)]) && !t.fetches[id(71)] && !t.fetches[id(72)] && after.badge === "40" && after.fish === "wary",
      JSON.stringify({ analyze: t.analyze, done: done.badge, after }));
  });

  ok("no service-worker, Gmail page or popup errors", errors.length === 0, errors.join(" | "));
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
  for (const d of ["_metadata", "trackers/_metadata"]) fs.rmSync(path.join(EXT, d), { recursive: true, force: true });
  const bad = results.filter((r) => !r).length;
  console.log(`Screenshots: ${OUT}`);
  console.log(bad ? `\n${bad} FAILED` : `\nAll ${results.length} browser checks passed.`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

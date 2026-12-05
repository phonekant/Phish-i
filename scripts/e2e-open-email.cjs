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
for (let n = 10; n < 20; n++) THREADS[tok(n)] = [id(n)];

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
  self.T = { gates: {}, fetches: {}, analyze: [], scores: {}, classifier: "model", fail: {}, icons: {}, phishy: {}, signedOut: false };
  chrome.identity.getAuthToken = async () => { if (T.signedOut) throw new Error("not signed in"); return { token: "fake-token" }; };
  chrome.identity.removeCachedAuthToken = async () => {};
  chrome.identity.clearAllCachedAuthTokens = async () => {};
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
    const phishy = T.phishy[mid];
    const headers = phishy
      ? [{ name: "From", value: "PayPal Security <alerts@paypa1-secure.com>" }, { name: "Reply-To", value: "help@other-domain.ru" },
        { name: "Authentication-Results", value: "mx.google.com; spf=fail; dkim=none; dmarc=fail" }]
      : [{ name: "From", value: "Sender <s@example.com>" }];
    const text = phishy
      ? "Dear customer, your account will be suspended within 24 hours. Verify your account password immediately: http://paypa1-secure.com/login. Pay the fee by gift card."
      : "Hello, see you at noon.";
    return new Response(JSON.stringify({
      id: mid, threadId: "t" + mid, labelIds: ["INBOX"],
      payload: { mimeType: "text/plain", headers: [...headers, { name: "Subject", value: "S-" + mid }], body: { data: b64url(text) } },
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
    const banner = await gmail.evaluate(() => {
      const hosts = document.querySelectorAll("[data-phishi-banner]");
      const host = hosts[0];
      const box = host?.shadowRoot?.querySelector("#safety-ext-banner");
      return host ? { count: hosts.length, id: host.dataset.phishiBanner, above: host.nextElementSibling?.getAttribute("data-legacy-message-id") ?? null,
        text: box?.innerText ?? "", bg: box ? getComputedStyle(box).backgroundColor : null, position: box ? getComputedStyle(box).position : null } : null;
    });
    return { banner, rulesScore: state?.result?.risk?.source === "rules" ? state.result.risk.score : undefined, badge, fish: t.icons[tabId]?.match(/fish-(\w+)-16/)?.[1] ?? null, ...p, state: state?.state ?? null, stateId: state?.messageId ?? null };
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

  // ================= Part 2: the "Possible phishing" banner =================
  await toInbox();
  const bannerGone = (v) => v.banner === null;

  await step("banner 64 vs 65", async () => {
    await set(([a, b]) => { T.scores[a] = 64; T.scores[b] = 65; }, [id(10), id(11)]);
    await open(`#inbox/${tok(10)}`);
    const v64 = await waitFor((v) => v.state === "result" && v.stateId === id(10), "64 result");
    await sleep(600);
    const v64later = await view();
    await toInbox();
    await open(`#inbox/${tok(11)}`);
    const v65 = await waitFor((v) => v.state === "result" && v.stateId === id(11) && v.banner, "65 banner");
    ok("banner: model 64 -> no banner, wary fish, yellow 64; model 65 -> banner above the message, alarmed fish, red 65",
      v64later.banner === null && v64later.badge === "64" && v64later.fish === "wary" &&
      v65.badge === "65" && v65.fish === "alarmed" && v65.mood === "alarmed" && v65.banner.above === id(11) && v65.banner.count === 1 &&
      /Possible phishing/.test(v65.banner.text) && /65 out of 100/.test(v65.banner.text) && /Dismiss/.test(v65.banner.text),
      JSON.stringify({ v64: v64later, v65 }));
    ok("banner: Maggie's styles load in the shadow root with the placement override (danger red, not fixed)",
      v65.banner.bg === "rgb(161, 37, 33)" && v65.banner.position === "relative", JSON.stringify(v65.banner));
    await gmail.screenshot({ path: path.join(OUT, "part2-banner.png") });
  });

  await step("banner removed on inbox", async () => {
    await open("#inbox");
    await sleep(100); // well before the mock redraws (400 ms)
    const v = await view();
    ok("banner: removed at once when returning to the inbox", v.banner === null, JSON.stringify(v.banner));
    await waitFor((v) => v.state === "none" && v.badge === "", "inbox");
  });

  await step("dismiss", async () => {
    await set(([a, b]) => { T.scores[a] = 88; T.scores[b] = 77; }, [id(12), id(13)]);
    await open(`#inbox/${tok(12)}`);
    await waitFor((v) => v.banner?.id === id(12), "banner 12");
    await gmail.evaluate(() => window.rerender());
    const redrawn = await waitFor((v) => v.banner?.id === id(12) && v.banner.above === id(12), "banner back after a redraw");
    await gmail.getByRole("button", { name: "Dismiss" }).click();
    const afterClick = await view();
    for (let i = 0; i < 3; i++) { await gmail.evaluate(() => window.rerender()); await sleep(300); }
    const afterRedraws = await view();
    await open(`#inbox/${tok(13)}`);
    const other = await waitFor((v) => v.banner?.id === id(13), "banner for another email");
    await open(`#inbox/${tok(12)}`);
    const back = await waitFor((v) => v.state === "result" && v.stateId === id(12), "back to the dismissed email");
    await sleep(600);
    const backLater = await view();
    ok("dismiss: the banner returns after a plain Gmail redraw; once dismissed it stays hidden for that message across redraws and revisits, still shows for others",
      redrawn.banner.count === 1 && afterClick.banner === null && afterRedraws.banner === null && other.banner.above === id(13) &&
      backLater.banner === null && backLater.badge === "88" && backLater.fish === "alarmed",
      JSON.stringify({ redrawn: redrawn.banner, afterClick: afterClick.banner, afterRedraws: afterRedraws.banner, other: other.banner?.id, back: back.badge, backLater: backLater.banner }));
  });
  await toInbox();

  await step("banner rapid changes", async () => {
    await set(([a, b, c]) => { T.scores[a] = 92; T.scores[b] = 20; T.scores[c] = 95; }, [id(14), id(15), id(16)]);
    await open(`#inbox/${tok(14)}`);
    await waitFor((v) => v.banner?.id === id(14), "banner A");
    await open(`#inbox/${tok(15)}`);
    await sleep(100);
    const switched = await view();
    await gate(id(16));
    await open(`#inbox/${tok(16)}`);   // C (danger) held
    await sleep(150);
    await open(`#inbox/${tok(15)}`);   // straight back to B (low)
    const b = await waitFor((v) => v.state === "result" && v.stateId === id(15), "B result");
    await release(id(16));
    await sleep(1500);
    const after = await view();
    ok("rapid changes: the banner goes at once on switching; a late danger scan for C never puts a banner on B",
      switched.banner === null && b.banner === null && after.banner === null && after.badge === "20" && after.stateId === id(15),
      JSON.stringify({ switched: switched.banner, after }));
  });
  await toInbox();

  await step("banner protection off", async () => {
    await set((a) => { T.scores[a] = 90; }, id(17));
    await open(`#inbox/${tok(17)}`);
    await waitFor((v) => v.banner?.id === id(17), "banner");
    await settings({ enabled: false });
    await sleep(100);
    const offNow = await view();
    await settings({});
    await waitFor((v) => v.banner?.id === id(17), "banner back after protection on (email re-checked)");
    await toInbox();
    await gate(id(17)); await set((a) => { delete T.fetches[a]; }, id(17));
    await settings({ email: false }); await settings({}); // drop the cached result so the next open really scans
    await open(`#inbox/${tok(17)}`);
    await waitFor((v) => v.state === "pending" && v.stateId === id(17), "pending");
    await settings({ enabled: false });
    await waitFor((v) => v.fish === "asleep", "asleep");
    await release(id(17));
    await sleep(1500);
    const after = await view();
    ok("protection off: removes the banner at once; off while a scan is pending -> no banner, no badge, asleep fish after it finishes",
      offNow.banner === null && after.banner === null && after.badge === "" && after.fish === "asleep" && after.mood === "asleep",
      JSON.stringify({ offNow: offNow.banner, after }));
    await settings({});
  });
  await toInbox();

  await step("banner sign out", async () => {
    await set((a) => { T.scores[a] = 90; }, id(18));
    await set(() => chrome.storage.local.set({ phishiSignedIn: true }));
    await open(`#inbox/${tok(18)}`);
    await waitFor((v) => v.banner?.id === id(18), "banner");
    await set(() => { T.signedOut = true; });
    await popup.evaluate(() => chrome.runtime.sendMessage({ type: "phishi:signOut" }));
    await sleep(150);
    const now = await view();
    const later = await waitFor((v) => v.headline === "Sign in to check your Gmail", "signed-out popup");
    ok("sign out: the banner is removed at once and the badge cleared",
      now.banner === null && later.banner === null && later.badge === "", JSON.stringify({ now: now.banner, later }));
    await set(() => { T.signedOut = false; });
    await set(() => chrome.storage.local.set({ phishiSignedIn: true }));
  });
  await toInbox();

  await step("banner rules-only", async () => {
    await set((a) => { T.phishy[a] = true; T.classifier = "throw"; }, id(19));
    await open(`#inbox/${tok(19)}`);
    const v = await waitFor((v) => v.state === "unavailable" && v.stateId === id(19), "rules-only");
    await sleep(600);
    const later = await view();
    await popup.screenshot({ path: path.join(OUT, "part2-popup-rules-only.png") });
    ok(`rules-only (rules score ${later.rulesScore}): no banner, '!' badge, at most the wary fish, "didn't run" note`,
      later.banner === null && later.badge === "!" && ["happy", "wary"].includes(later.fish) && ["happy", "wary"].includes(later.mood) &&
      later.note === "The email model didn't run — this is a rules-only check.", JSON.stringify(later));
    await set(() => { T.classifier = "model"; });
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

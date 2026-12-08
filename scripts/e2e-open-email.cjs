#!/usr/bin/env node
// Browser check: the score follows the open email, in real Chromium, on a mock Gmail page.
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
// Usage: node scripts/e2e-open-email.cjs   (screenshots go to the OS temp folder)
//
// What is real: the extension (worker, content scripts, popup), Chrome's badge/icon, messaging and
// storage. Caroline's website check runs (DOMAIN_DETECTION_READY true) against a Tranco fixture in
// self.fetch: unreachable while the Gmail checks run, then a small fixed list of popular sites for
// the popup's website checks at the end. Nothing reaches the network.
// What is faked inside the worker: the OAuth token, the Gmail API (self.fetch) and the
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
for (let n = 10; n < 32; n++) THREADS[tok(n)] = [id(n)];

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
  self.T = { tranco: "down", trancoFetches: [], gates: {}, fetches: {}, analyze: [], scores: {}, classifier: "model", fail: {}, icons: {}, phishy: {}, kind: {}, signedOut: false };
  chrome.identity.getAuthToken = async () => { if (T.signedOut) throw new Error("not signed in"); return { token: "fake-token" }; };
  chrome.identity.removeCachedAuthToken = async () => {};
  chrome.identity.clearAllCachedAuthTokens = async () => {};
  const realFetch = self.fetch.bind(self);
  self.fetch = async (url, init) => {
    url = String(url);
    if (url.startsWith("https://tranco-list.eu/")) {
      T.trancoFetches.push(url);
      if (T.tranco === "down") throw new TypeError("Failed to fetch");
      const download = "https://tranco-list.eu/download/FIXTURE/full";
      if (url === "https://tranco-list.eu/api/lists/date/latest?subdomains=true") {
        return new Response(JSON.stringify({ list_id: "FIXTURE", available: true, failed: false, download }), { status: 200 });
      }
      if (url === download) {
        const list = ["google.com", "mail.google.com", "example.com", "news.example.com", "paypal.com", "www.paypal.com", "amazon.com",
          "www.amazon.com", "wikipedia.org", "en.wikipedia.org", "github.com", "microsoft.com", "apple.com", "chase.com"];
        return new Response(list.map((d, i) => `${i + 1},${d}`).join("\n"), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }
    if (!url.startsWith("https://gmail.googleapis.com/")) return realFetch(url, init);
    const m = url.match(/\/messages\/([^?]+)\?format=full/);
    if (!m) { // countMessagesFrom: a known sender for "clean" and "urgent" emails
      const known = Object.values(T.kind).length && /from%3Aknown%40example\.com/.test(url);
      return new Response(JSON.stringify({ messages: known ? [{ id: "1" }, { id: "2" }, { id: "3" }] : [] }), { status: 200 });
    }
    const mid = decodeURIComponent(m[1]);
    T.fetches[mid] = (T.fetches[mid] ?? 0) + 1;
    const gate = T.gates[mid];
    if (gate && !gate.used) { gate.used = true; await gate.promise; }
    if (T.fail[mid]) return new Response("backend error", { status: 500 });
    const kind = T.kind[mid];
    if (kind === "clean" || kind === "urgent") {
      return new Response(JSON.stringify({
        id: mid, threadId: "t" + mid, labelIds: ["INBOX"],
        payload: { mimeType: "text/plain", headers: [{ name: "From", value: "Kim <known@example.com>" }, { name: "Subject", value: "S-" + mid },
          { name: "Authentication-Results", value: "mx.google.com; spf=pass smtp.mailfrom=example.com; dkim=pass header.d=example.com; dmarc=pass header.from=example.com" }],
        body: { data: b64url(kind === "urgent" ? "Can you send me the report as soon as possible? Thanks." : "Lunch tomorrow at noon? Thanks.") } },
      }), { status: 200 });
    }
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
  chrome.action.setIcon = (details, ...callback) => { T.icons[details.tabId ?? "default"] = details.path?.[16]; return realIcon(details, ...callback); };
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
  // Chrome's own error list for the extension (what chrome://extensions shows, including
  // "Unchecked runtime.lastError" entries that never reach the worker's console).
  const devPage = await context.newPage();
  await devPage.goto("chrome://extensions");
  await devPage.evaluate(() => new Promise((r) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)));
  await devPage.evaluate((id) => new Promise((r) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, errorCollection: true }, r)), extId);
  const chromeErrors = () => devPage.evaluate((id) => new Promise((r) => chrome.developerPrivate.getExtensionInfo(id, (info) =>
    r((info.runtimeErrors ?? []).map((e) => `${e.message} [${e.contextUrl || "Unknown"}]`)))), extId);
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
    // A scored state counts only once the popup and the badge show it too (they update just after).
    const settled = (v) => v.state === "result" ? v.score !== null && v.badge !== ""
      : v.state === "unavailable" ? v.note !== null && v.badge !== "" : true;
    while (Date.now() < end) { v = await view(); if (pred(v) && settled(v)) return v; await sleep(100); }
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

  // ================= Part 3: "See why" explains each sign =================
  await toInbox();
  const why = () => popup.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.textContent ?? null;
    return {
      headline: text("#view [data-headline]"), label: text("#view [data-why-label]"), model: text("#view .model-line"), head: text("#view .signals-head"),
      signals: [...document.querySelectorAll("#view .list li.signal")].map((li) => ({
        noticed: li.querySelector(".signal-noticed")?.textContent, evidence: li.querySelector(".signal-evidence")?.textContent ?? null,
        why: li.querySelector(".signal-why")?.textContent, next: li.querySelector(".signal-next")?.textContent })),
      items: [...document.querySelectorAll("#view .list li:not(.signal)")].map((li) => li.textContent.trim()),
      note: text("#view [data-note]:not([hidden])"),
    };
  });
  const bannerParts = () => gmail.evaluate(() => {
    const box = document.querySelector("[data-phishi-banner]")?.shadowRoot;
    return box ? { noticed: [...box.querySelectorAll(".safety-ext-reasons li")].map((li) => li.textContent), next: box.querySelector(".safety-ext-advice")?.textContent } : null;
  });

  await step("see why low with a sign", async () => {
    await set((a) => { T.kind[a] = "urgent"; T.scores[a] = 15; }, id(20));
    await open(`#inbox/${tok(20)}`);
    await waitFor((v) => v.state === "result" && v.stateId === id(20), "result");
    const w = await why();
    await popup.evaluate(() => document.querySelector("#view .why").open = true);
    await sleep(1500); // let the signs finish arriving (Phone's list animation)
    await popup.screenshot({ path: path.join(OUT, "part3-low-with-sign.png") });
    ok("See why, low score with an observed sign: 'No phishing warning'; model line apart; the sign with what/why/next step",
      w.headline === "No phishing warning" && w.label === "See why" && /^Model score: 15 out of 100/.test(w.model) && w.head === "What Phish-i noticed" &&
      w.signals.length === 1 && w.signals[0].noticed === "This email pressures you to act quickly." &&
      w.signals[0].why === "Urgency can make people skip verification." && w.signals[0].next === "Confirm the request through a contact or website you already know.",
      JSON.stringify(w));
  });
  await toInbox();

  await step("see why no signs", async () => {
    await set(([a, b]) => { T.kind[a] = "clean"; T.scores[a] = 12; T.kind[b] = "clean"; T.scores[b] = 80; }, [id(21), id(22)]);
    await open(`#inbox/${tok(21)}`);
    await waitFor((v) => v.state === "result" && v.stateId === id(21), "result");
    const low = await why();
    await toInbox();
    await open(`#inbox/${tok(22)}`);
    await waitFor((v) => v.state === "result" && v.stateId === id(22) && v.banner, "banner");
    const high = await why();
    const banner = await bannerParts();
    await gmail.screenshot({ path: path.join(OUT, "part3-banner-no-signs.png") });
    ok("See why, no observed signs: low says 'No warning signs found'; a model warning says no specific sign was noticed (popup and banner agree)",
      low.headline === "No warning signs found" && low.label === "See what Phish-i checked" && low.signals.length === 0 && low.items[0] === "No warning signs found." &&
      high.headline === "This email looks like phishing" && high.signals.length === 0 && /^Model score: 80/.test(high.model) &&
      high.items[0] === banner.noticed[0] && high.items[1] === banner.next && /did not notice a specific warning sign/.test(banner.noticed[0]),
      JSON.stringify({ low, high, banner }));
  });
  await toInbox();

  await step("see why rules-only", async () => {
    await set((a) => { T.phishy[a] = true; T.classifier = "throw"; }, id(23));
    await open(`#inbox/${tok(23)}`);
    const v = await waitFor((v) => v.state === "unavailable" && v.stateId === id(23), "rules-only");
    const w = await why();
    await popup.evaluate(() => document.querySelector("#view .why").open = true);
    await sleep(1500);
    await popup.screenshot({ path: path.join(OUT, "part3-rules-only.png"), fullPage: true });
    ok("See why, rules-only: 'didn't run' note and model line, signs explained, '!' badge, no banner, at most the wary fish",
      w.note === "The email model didn't run — this is a rules-only check." && /didn't run, so this score comes only from the signs below/.test(w.model) &&
      w.signals.length === 3 && w.signals.every((s) => s.noticed && s.why && s.next) && v.badge === "!" && v.banner === null && ["happy", "wary"].includes(v.fish),
      JSON.stringify({ w, badge: v.badge, fish: v.fish }));
    await set(() => { T.classifier = "model"; });
  });
  await toInbox();

  await step("banner and popup agree", async () => {
    await set((a) => { T.phishy[a] = true; T.scores[a] = 90; }, id(23));
    await settings({ email: false }); await settings({}); // drop the rules-only result
    await open(`#inbox/${tok(23)}`);
    await waitFor((v) => v.state === "result" && v.stateId === id(23) && v.banner, "banner");
    const w = await why();
    const banner = await bannerParts();
    ok("banner and popup give the same guidance: the banner's two signs are the popup's first two, and its next step is shown in the popup",
      JSON.stringify(banner.noticed) === JSON.stringify(w.signals.slice(0, 2).map((s) => s.noticed)) &&
      (w.signals.some((s) => s.next === banner.next) || w.items.includes(banner.next)),
      JSON.stringify({ banner, popup: w.signals.map((s) => [s.noticed, s.next]), items: w.items }));
  });

  // ================= Gauge: only for model scores =================
  await toInbox();
  const gaugeOf = () => popup.evaluate(async () => {
    // Measure where the marker ends up, after its sweep animation has finished.
    await Promise.all(document.querySelectorAll("#view .marker").length ? document.querySelector("#view .marker").getAnimations().map((a) => a.finished) : []);
    const gauge = document.querySelector("#view .gauge");
    const tick = document.querySelector("#view .gauge .tick");
    let zone = null;
    if (tick) {
      const r = tick.getBoundingClientRect();
      const x = r.left + r.width / 2;
      zone = [...document.querySelectorAll("#view .meter > i")].find((b) => { const q = b.getBoundingClientRect(); return x >= q.left - 1 && x <= q.right + 1; })?.className ?? "outside";
    }
    return { gauge: !!gauge, marker: !!document.querySelector("#view .marker"), zone, label: document.querySelector("#view .gauge-read span")?.textContent ?? null };
  });
  const badgeColor = () => sw.evaluate((tabId) => chrome.action.getBadgeBackgroundColor({ tabId }), tabId);
  // Open "See why" once the popup has settled, then let the signs finish arriving.
  const openWhy = async () => {
    await sleep(800);
    await popup.evaluate(() => { const d = document.querySelector("#view .why"); if (d) d.open = true; });
    await sleep(300);
    // The popup is a background tab, where Chrome can hold animations: wait for every finite one
    // (the gauge sweep, the signs arriving) to end before measuring or taking a screenshot.
    await popup.evaluate(() => Promise.all(document.getAnimations()
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
      .map((a) => a.finished.catch(() => {}))));
  };

  await step("gauge rules-only", async () => {
    await set((a) => { T.phishy[a] = true; T.classifier = "throw"; }, id(27));
    await open(`#inbox/${tok(27)}`);
    const v = await waitFor((v) => v.state === "unavailable" && v.stateId === id(27), "rules-only");
    await openWhy();
    const g = await gaugeOf();
    const w = await why();
    const visible = await popup.evaluate(() => [...document.querySelectorAll("#view .list li.signal")].every((li) =>
      li.checkVisibility() && li.getBoundingClientRect().height > 0 && Number(getComputedStyle(li).opacity) > 0.99));
    const color = await badgeColor();
    await popup.screenshot({ path: path.join(OUT, "gauge-rules-only-98.png"), fullPage: true });
    ok(`rules-only (rules score ${v.rulesScore}): no gauge or marker in the DOM; message, signs and next steps visible; wary fish; amber '!' badge; no banner`,
      v.rulesScore === 98 && !g.gauge && !g.marker && w.note === "The email model didn't run — this is a rules-only check." &&
      /didn't run, so this score comes only from the signs below/.test(w.model) && w.signals.length > 0 && w.signals.every((s) => s.noticed && s.why && s.next) && visible &&
      v.fish === "wary" && v.mood === "wary" && v.badge === "!" && JSON.stringify(color) === JSON.stringify([248, 176, 38, 255]) && v.banner === null,
      JSON.stringify({ rulesScore: v.rulesScore, gauge: g, note: w.note, signals: w.signals.length, visible, fish: v.fish, mood: v.mood, badge: v.badge, color, banner: v.banner }));
    await set(() => { T.classifier = "model"; });
  });
  await toInbox();

  for (const [n, score, zone, fish] of [[24, 15, "m-low", "happy"], [25, 45, "m-careful", "wary"], [26, 80, "m-danger", "alarmed"]]) {
    await step(`gauge model ${score}`, async () => {
      await set(([a, sc]) => { T.kind[a] = "clean"; T.scores[a] = sc; }, [id(n), score]);
      await open(`#inbox/${tok(n)}`);
      const v = await waitFor((v) => v.state === "result" && v.stateId === id(n), `model ${score}`);
      await openWhy();
      const g = await gaugeOf();
      await popup.screenshot({ path: path.join(OUT, `gauge-model-${score}.png`), fullPage: true });
      ok(`model ${score}: the gauge and marker render, marker in the ${zone.slice(2)} zone`,
        g.gauge && g.marker && g.zone === zone && v.score === String(score) && v.fish === fish, JSON.stringify({ gauge: g, score: v.score, fish: v.fish }));
    });
    await toInbox();
  }

  // Caroline's website check. Tranco has been unreachable for every check above: opening Gmail
  // started a lookup, it failed, and the email checks still ran.
  await step("website check: tranco outage", async () => {
    const outage = await sw.evaluate(async (tab) => ({
      fetches: T.trancoFetches.slice(), stored: (await chrome.storage.session.get(`tab_${tab}`))[`tab_${tab}`] ?? null,
    }), tabId);
    const failures = errors.filter((e) => e.startsWith("sw: Domain detection failed"));
    ok("Tranco unreachable: opening Gmail started a lookup, it failed and was stored as an error; every Gmail check above still passed",
      outage.fetches.includes("https://tranco-list.eu/api/lists/date/latest?subdomains=true") && outage.stored?.status === "error" && failures.length > 0,
      JSON.stringify({ fetches: outage.fetches.length, stored: outage.stored?.status, failures: failures.length }));
    for (const f of failures) errors.splice(errors.indexOf(f), 1); // expected while Tranco is down
  });

  // With Tranco up: the popup shows the detector's actual result for the website open in this tab.
  await set(() => { T.tranco = "up"; T.trancoFetches = []; });
  const page = "<title>Site</title><p>A page</p>";
  const websiteView = () => popup.evaluate(() => {
    const v = document.querySelector("#view .verdict");
    return { tone: [...(v?.classList ?? [])].find((c) => c.startsWith("tone-")) ?? null, mood: v?.querySelector(".scene")?.dataset.mood ?? null,
      headline: v?.querySelector("[data-headline]")?.textContent ?? null, text: v?.querySelector("[data-text]")?.textContent ?? null };
  });
  const visit = async (host, label) => {
    await context.route(`https://${host}/**`, (route) => route.fulfill({ contentType: "text/html", body: page }));
    const site = await context.newPage();
    await site.goto(`https://${host}/`);
    await site.bringToFront();
    const siteTab = await sw.evaluate(async (h) => (await chrome.tabs.query({ url: `https://${h}/*` }))[0].id, host);
    let stored = null;
    for (let i = 0; i < 80 && stored?.status !== "complete" && stored?.status !== "error"; i++) {
      await sleep(100);
      stored = await sw.evaluate(async (t) => (await chrome.storage.session.get(`tab_${t}`))[`tab_${t}`] ?? null, siteTab);
    }
    await popup.reload();
    let v;
    for (let i = 0; i < 50; i++) { v = await websiteView(); if (v.headline && v.headline !== "Checking this website…") break; await sleep(100); }
    await popup.screenshot({ path: path.join(OUT, `website-${label}.png`), fullPage: true });
    await site.close();
    return { stored, v };
  };
  const cases = [
    ["news.example.com", "trusted", (r) => r.stored?.verdict === "trusted-domain" && r.stored.riskScore === 0 && r.v.tone === "tone-safe" && r.v.mood === "happy" &&
      r.v.headline === "No fake-website signs found" && r.v.text === "news.example.com is a well-known website. Website risk score: 0 out of 100."],
    ["quiet-bakery-garden.org", "no-match", (r) => r.stored?.verdict === "no-match-found" && r.v.tone === "tone-neutral" && r.v.mood === "happy" &&
      r.v.headline === "No lookalike found" && r.v.text.includes(`Website risk score: ${r.stored.riskScore} out of 100.`)],
    ["paypa1.com", "lookalike", (r) => /impersonation/.test(r.stored?.verdict) && r.stored.impersonatedDomains.includes("paypal.com") &&
      r.v.text.includes(`Website risk score: ${r.stored.riskScore} out of 100.`) && r.v.text.startsWith("paypa1.com looks like paypal.com") &&
      (r.stored.riskScore >= 75 ? r.v.tone === "tone-danger" && r.v.mood === "alarmed" && r.v.headline === "This website may be fake"
        : r.v.tone === "tone-caution" && r.v.mood === "wary" && r.v.headline === "Be careful with this website")],
    ["login-amazon-account.com", "known-phishing", (r) => r.stored?.verdict === "known-phishing" && r.stored.riskScore === 100 && r.v.tone === "tone-danger" &&
      r.v.headline === "This is a known phishing website" && r.v.text.includes("imitate amazon.com") && r.v.text.includes("Website risk score: 100 out of 100.")],
  ];
  for (const [host, label, pass] of cases) {
    await step(`website ${label}`, async () => {
      const r = await visit(host, label);
      ok(`website check, ${label} (${host}): the popup shows the detector's stored result and score`, pass(r),
        JSON.stringify({ verdict: r.stored?.verdict, score: r.stored?.riskScore, like: r.stored?.impersonatedDomains, view: r.v }));
    });
  }
  await step("website check: one list download", async () => {
    const fetches = await sw.evaluate(() => T.trancoFetches.slice());
    ok("the Tranco list was downloaded once for all four sites", fetches.length === 2, JSON.stringify(fetches));
  });
  await gmail.bringToFront();
  await popup.reload();
  await step("gmail tab after websites", async () => {
    const v = await waitFor((v) => v.headline === "Open an email to check it", "gmail tab again");
    ok("back on Gmail: the popup shows the email view, not a website result", v.headline === "Open an email to check it", JSON.stringify(v));
  });

  // ---- Closing a tab while work for it is pending (regression: "No tab with id: ...") ----
  // Every tab-specific job must treat a closed tab as normal cleanup: no Chrome error, no state put
  // back for the closed tab, and the tabs that stay open keep working.
  const chromeErrorsBefore = (await chromeErrors()).length;
  // pagead2.googlesyndication.com is in David's tracker list (trackers/data/entity_map.json).
  const tracked = "<title>Site</title><p>A page</p><img src=\"https://pagead2.googlesyndication.com/pixel.gif\">";
  await context.route("https://closing-*.example.com/**", (route) => route.fulfill({ contentType: "text/html", body: tracked }));
  const tabState = (tab) => sw.evaluate(async (tab) => {
    const all = await chrome.storage.session.get(null);
    return { domain: all[`tab_${tab}`] ?? null, trackers: all[`trackers_tab_${tab}`] ?? null,
      total: all.phishiTrackerTotals?.[tab] ?? null, email: all.phishiEmailByTab?.[tab] ?? null };
  }, tab);
  const tabIdOf = (host) => sw.evaluate(async (h) => (await chrome.tabs.query({ url: `https://${h}/*` }))[0]?.id, host);
  const closedIds = [];

  await step("close during toolbar refresh and website lookup", async () => {
    // Commit only (website lookup starting), and 0-150 ms after load (toolbar refresh queued).
    for (const [n, wait] of [[1, "commit"], [2, 0], [3, 50], [4, 100], [5, 150]]) {
      const host = `closing-${n}.example.com`;
      const page = await context.newPage();
      await page.goto(`https://${host}/`, { waitUntil: wait === "commit" ? "commit" : "load" });
      closedIds.push(await tabIdOf(host));
      if (wait !== "commit") await sleep(wait);
      await page.close();
    }
    await sleep(1500);
    const states = await Promise.all(closedIds.map(tabState));
    ok("tabs closed during their toolbar refresh or website lookup: nothing stored for them afterwards",
      states.every((st) => Object.values(st).every((v) => v === null)), JSON.stringify(states));
  });

  await step("popup tracker request for a closed tab", async () => {
    // The popup's request must be answered, not left open until Chrome gives up on it.
    const ask = (tabId) => popup.evaluate((tabId) => Promise.race([
      chrome.runtime.sendMessage({ type: "GET_TAB_TRACKERS", tabId })
        .then((r) => ({ answered: true, trackers: r?.trackers?.length ?? null, error: r?.error ?? null }), (e) => ({ answered: false, error: e.message })),
      new Promise((r) => setTimeout(() => r({ answered: false, error: "no answer within 3 s" }), 3000)),
    ]), tabId);
    const page = await context.newPage();
    await page.goto("https://closing-6.example.com/");
    const tab = await tabIdOf("closing-6.example.com");
    // The popup asks for the tab's trackers just as the tab closes.
    const [reply] = await Promise.all([ask(tab), page.close()]);
    await sleep(300);
    const late = await ask(tab);
    const st = await tabState(tab);
    ok("the popup's GET_TAB_TRACKERS for a closing or closed tab gets an answer (no trackers), and the tab's tracker state stays cleared",
      reply.answered && !reply.error && late.answered && late.trackers === 0 && !late.error && st.trackers === null && st.total === null,
      JSON.stringify({ reply, late, st }));
  });

  await step("close a Gmail tab during a scan", async () => {
    const gmail2 = await context.newPage();
    await gmail2.goto("https://mail.google.com/mail/u/0/#inbox");
    const tab2 = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://mail.google.com/*" })).map((t) => t.id).sort((a, b) => b - a)[0]);
    await set(([a]) => { T.scores[a] = 80; }, [id(28)]);
    await gate(id(28));
    await gmail2.evaluate((h) => { location.hash = h; }, `#inbox/${tok(28)}`);
    for (let i = 0; i < 50 && !(await T()).fetches[id(28)]; i++) await sleep(100); // the scan is waiting on Gmail
    await gmail2.close();
    await sleep(200);
    await release(id(28)); // the scan finishes after its tab closed
    await sleep(1500);
    const st = await tabState(tab2);
    ok("Gmail tab closed while its scan was pending: no email state or toolbar update comes back for it",
      st.email === null, JSON.stringify(st));
  });

  await step("open tabs still work after the closes", async () => {
    // Gmail: the tab that stayed open still scores emails, with the badge.
    await set(([a]) => { T.scores[a] = 80; }, [id(29)]);
    await open(`#inbox/${tok(29)}`);
    const v = await waitFor((v) => v.state === "result" && v.stateId === id(29), "email after closes");
    // Website and trackers: a site tab that stays open gets its lookup and its tracker list.
    const page = await context.newPage();
    await page.goto("https://closing-7.example.com/");
    const tab = await tabIdOf("closing-7.example.com");
    let st;
    for (let i = 0; i < 50; i++) { st = await tabState(tab); if (st.domain?.status === "complete" && st.trackers?.length) break; await sleep(100); }
    const report = await popup.evaluate((tabId) => chrome.runtime.sendMessage({ type: "GET_TAB_TRACKERS", tabId }), tab);
    await page.close();
    await gmail.bringToFront();
    ok("tabs that stay open: Gmail still scores (80, badge), the website check completes and trackers are recorded and reported",
      v.score === "80" && v.badge === "80" && st.domain?.status === "complete" && st.trackers?.length === 1 && st.total === 1 && report?.trackers?.length === 1,
      JSON.stringify({ score: v.score, badge: v.badge, domain: st.domain?.status, trackers: st.trackers?.length, total: st.total, reported: report?.trackers?.length }));
    await toInbox();
  });

  const newChromeErrors = (await chromeErrors()).slice(chromeErrorsBefore);
  ok("Chrome recorded no new extension errors while tabs closed (no \"No tab with id\")", newChromeErrors.length === 0, newChromeErrors.join(" | "));

  ok("no service-worker, Gmail page or popup errors", errors.length === 0, errors.join(" | "));
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
  for (const d of ["_metadata", "trackers/_metadata"]) fs.rmSync(path.join(EXT, d), { recursive: true, force: true });
  const bad = results.filter((r) => !r).length;
  console.log(`Screenshots: ${OUT}`);
  console.log(bad ? `\n${bad} FAILED` : `\nAll ${results.length} browser checks passed.`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

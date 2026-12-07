import { buildScene } from "./scene.js";
import { LEVELS } from "../scoring/levels.js";
import { EMAIL_BY_TAB_KEY, GMAIL_ORIGIN, shownLevel } from "../gmail/badge.js";
import { getSettings, setSettings } from "../settings.js";
import { DOMAIN_DETECTION_READY } from "../config.js";
import { TOPIC_OF, LEARN_KEY } from "../learn/topics.js";

// How each risk level looks. The fish mood and the hook repeat the level for people who do not read the number.
const LOOK = {
  low: { tone: "tone-safe", mood: "happy", icon: "#i-ok", headline: "No warning signs found", colour: "var(--g-green)" },
  careful: { tone: "tone-caution", mood: "wary", bait: "high", icon: "#i-caution", headline: "Be careful with this email", colour: "var(--level-yellow)" },
  danger: { tone: "tone-danger", mood: "alarmed", bait: "low", icon: "#i-alert", headline: "This email looks like phishing", colour: "var(--level-red)" },
};

// What each warning sign means and what to do: src/shared/advice.js, shared with the Gmail banner
// and loaded by popup.html before this module.
const Advice = globalThis.PhishiAdvice;
const MAX_SIGNALS = 3;

const send = (type) => chrome.runtime.sendMessage({ type });
const view = document.getElementById("view");
const clone = (id) => document.getElementById(id).content.firstElementChild.cloneNode(true);

function scene(root, { mood, bait, water = false }) {
  const element = root.querySelector(".scene");
  element.dataset.mood = mood;
  if (bait) {
    element.dataset.bait = "mail";
    if (bait === "high") element.dataset.baitHeight = "high";
  }
  element.classList.toggle("water", water);
  buildScene(element);
}

// One observed sign: what Phish-i noticed, the concrete evidence, why it matters, the next step.
function signalItem(signal) {
  const li = document.createElement("li");
  li.className = "signal";
  li.innerHTML = `<svg width="18" height="18"><use href="#b-careful"/></svg><span><b class="signal-noticed"></b><span class="signal-evidence"></span><span class="signal-why"></span><span class="signal-next"></span></span>`;
  // Email fields (in the evidence) are untrusted, so never innerHTML.
  li.querySelector(".signal-noticed").textContent = signal.noticed;
  const evidence = li.querySelector(".signal-evidence");
  if (signal.evidence) evidence.textContent = signal.evidence; else evidence.remove();
  li.querySelector(".signal-why").textContent = signal.why;
  li.querySelector(".signal-next").textContent = signal.next;
  // A link to the Learn page topic that explains the trick behind this sign.
  const topic = TOPIC_OF[signal.id];
  if (topic) {
    const link = document.createElement("a");
    link.className = "signal-learn";
    link.href = `../learn/learn.html#${topic[0]}`;
    link.target = "_blank";
    link.innerHTML = `<span></span><svg width="16" height="16"><use href="#i-arrow"/></svg>`;
    link.querySelector("span").textContent = topic[1];
    li.querySelector(":scope > span").append(link);
  }
  return li;
}

// The model's part of the verdict, kept apart from the signs Phish-i noticed.
function modelLine(risk) {
  const p = document.createElement("p");
  p.className = "model-line";
  p.textContent = risk.source !== "model"
    ? "The email model didn't run, so this score comes only from the signs below."
    : risk.capped
      ? `Model score: ${risk.modelScore} out of 100. Gmail confirmed that this email comes from ${risk.domain}, and Phish-i found no sign of a fake sender, link or attachment, so Phish-i shows a lower score of ${risk.score}.`
      : `Model score: ${risk.score} out of 100. The Phish-i model compares the whole email with phishing and normal emails it learned from.`;
  return p;
}

function item(icon, text, todo = false) {
  const li = document.createElement("li");
  if (todo) li.className = "todo";
  li.innerHTML = `<svg width="18" height="18"><use href="${icon}"/></svg><span></span>`;
  li.querySelector("span").textContent = text; // email fields are untrusted, so never innerHTML
  return li;
}

function gauge(element, score, level) {
  element.style.setProperty("--score", score);
  element.style.setProperty("--level", LOOK[level.name].colour);
  element.setAttribute("aria-label", `Risk ${score} out of 100, ${level.label.toLowerCase()}`);
  let from = 0;
  const blocks = LEVELS.map((l) => { const width = l.to - from; from = l.to; return `<i class="m-${l.name}" style="flex: ${width}"></i>`; }).join("");
  element.innerHTML = `<div class="gauge-read" aria-hidden="true"><b><output>${score}</output><small> / 100</small></b><span>${level.label}</span></div>
    <div class="meter" aria-hidden="true">${blocks}<span class="marker"><span class="tick"></span></span></div>`;
  // The number counts up with the marker, so the eye reads one movement.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const out = element.querySelector("output");
  const start = performance.now() + 350;
  const step = (now) => {
    const t = Math.min(Math.max((now - start) / 1200, 0), 1);
    out.textContent = Math.round(score * (1 - Math.pow(1 - t, 4)));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// What Phish-i looked at, for an email with no warning signs. Only checks that ran are listed.
function checks(result) {
  const fired = new Set(result.reasons.map((r) => r.category));
  const lines = [];
  if (result.parsed.auth.dmarc === "pass") lines.push("Gmail confirmed which domain sent it.");
  if (!fired.has("sender")) lines.push("The sender's address matches its name.");
  if (result.parsed.links && !fired.has("links")) lines.push("Its links go where they say they go.");
  if (!fired.has("content")) lines.push("It does not ask for passwords or money.");
  if (result.parsed.attachments && !fired.has("attachments")) lines.push("Its attachments are normal file types.");
  return lines;
}

// The Learn page shows the signs of this email under each topic. Session storage, not the URL,
// because the evidence contains text from the email.
function saveForLearn(signals) {
  const byTopic = {};
  for (const signal of signals) {
    const topic = TOPIC_OF[signal.id]?.[0];
    if (topic) (byTopic[topic] ??= []).push([signal.noticed, signal.evidence ?? ""]);
  }
  chrome.storage.session.set({ [LEARN_KEY]: byTopic }).catch(() => {});
}

function renderEmail(result) {
  const { score } = result.risk;
  const level = shownLevel(result.risk); // a rules-only result shows at most "careful"
  const signals = Advice.signalsOf(result.reasons);
  saveForLearn(signals);
  // "No warning signs found" only when nothing fired; a low score with a sign is not a phishing warning.
  const look = level.name === "low" && signals.length ? { ...LOOK.low, headline: "No phishing warning" } : LOOK[level.name];
  const root = clone("email-verdict");
  root.classList.add(look.tone);
  scene(root, look);
  root.querySelector("[data-icon]").setAttribute("href", look.icon);
  root.querySelector("[data-headline]").textContent = look.headline;
  root.querySelector("[data-name]").textContent = result.from.name ? `“${result.from.name}”` : "";
  root.querySelector("[data-address]").textContent = result.from.address;
  if (result.risk.source === "model") gauge(root.querySelector(".gauge"), score, level);
  else {
    // The 30/65 gauge is for the model's score. A rules-only score is on a different scale, so
    // the gauge and its marker are removed instead of placing that number on it.
    root.querySelector(".gauge").remove();
    const note = root.querySelector("[data-note]");
    note.hidden = false;
    note.textContent = "The email model didn't run — this is a rules-only check.";
  }

  const list = root.querySelector(".list");
  root.querySelector("[data-why-label]").textContent = level.name === "low" && !signals.length ? "See what Phish-i checked" : "See why";
  list.before(modelLine(result.risk));
  if (signals.length) {
    const head = document.createElement("p");
    head.className = "signals-head";
    head.textContent = "What Phish-i noticed";
    list.before(head);
    const shown = signals.slice(0, MAX_SIGNALS);
    for (const signal of shown) list.append(signalItem(signal));
    // The banner's one next step (the most harmful action first); listed too if no shown sign has it.
    const first = Advice.nextStep(signals);
    if (!shown.some((signal) => signal.next === first)) list.append(item("#i-arrow", first, true));
  } else {
    if (level.name === "low") {
      list.append(item("#i-check", "No warning signs found."));
      for (const line of checks(result)) list.append(item("#i-check", line));
    } else {
      list.append(item("#b-careful", Advice.NO_SIGNALS));
      list.append(item("#i-arrow", Advice.nextStep([]), true));
    }
  }
  if (level.name === "low") {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "Phish-i can miss some phishing. If the email asks for something unusual, check with the sender another way.";
    list.after(note);
  }
  [...list.children].forEach((li, i) => li.style.setProperty("--i", i));
  view.replaceChildren(root);
}

function renderMessage({ tone = "tone-neutral", mood, water, icon, headline, text, action, onAction }) {
  const root = clone("message-verdict");
  root.classList.add(tone);
  scene(root, { mood, water });
  const use = root.querySelector("[data-icon]");
  if (icon) use.setAttribute("href", icon); else use.closest("svg").remove();
  root.querySelector("[data-headline]").textContent = headline;
  root.querySelector("[data-text]").textContent = text;
  if (action) {
    root.querySelector("[data-actions]").hidden = false;
    const button = root.querySelector("[data-action]");
    button.textContent = action;
    button.addEventListener("click", () => onAction(button));
  }
  view.replaceChildren(root);
}

async function signIn(button) {
  button.disabled = true;
  const res = await send("phishi:signIn");
  button.disabled = false;
  if (res?.ok) return render();
  const verdict = button.closest(".verdict");
  verdict.querySelector(".error")?.remove();
  const error = document.createElement("p");
  error.className = "error";
  error.textContent = res?.error ?? "Sign-in did not work. Try again.";
  verdict.append(error);
}

// The email open in the current tab, as the worker stored it (src/gmail/module.js). A tab that is
// not Gmail never shows an email score.
let shownTabId = null;
async function currentEmail() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  shownTabId = tab?.id ?? null;
  if (!tab?.url?.startsWith(GMAIL_ORIGIN)) return { gmail: false, email: null };
  const { [EMAIL_BY_TAB_KEY]: byTab = {} } = await chrome.storage.session.get(EMAIL_BY_TAB_KEY);
  return { gmail: true, email: byTab[tab.id] ?? null };
}

// Caroline's website check (domains/background.js) for the page open in the current tab, through
// her GET_ACTIVE_TAB_RESULT request. null when it doesn't apply: Gmail (the email view comes first),
// pages that aren't websites, the check is off, or no lookup ran for this page.
async function currentWebsite(settings) {
  if (!DOMAIN_DETECTION_READY || !settings.website) return null;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  shownTabId = tab?.id ?? null;
  if (!/^https?:/.test(tab?.url ?? "") || tab.url.startsWith(GMAIL_ORIGIN)) return null;
  const res = await chrome.runtime.sendMessage({ type: "GET_ACTIVE_TAB_RESULT" }).catch(() => null);
  const result = res?.success && res.tabId === tab.id ? res.result : null;
  return result && result.verdict !== "not-a-domain" ? result : null;
}

// The website result as a message card. Every value goes in with textContent (renderMessage).
function renderWebsite(site) {
  const host = site.hostname;
  if (site.status === "analyzing") {
    return renderMessage({ mood: "curious", water: true, headline: "Checking this website…", text: `Phish-i is comparing ${host} with well-known websites.` });
  }
  if (site.status !== "complete") {
    return renderMessage({
      tone: "tone-caution", mood: "curious", water: true, icon: "#i-caution",
      headline: "Phish-i couldn't check this website",
      text: `Something went wrong, so there is no result for ${host}. Reload the page to try again.`,
    });
  }
  const like = (site.impersonatedDomains ?? []).slice(0, 2).join(" or ") || "a well-known website";
  const score = `Website risk score: ${site.riskScore} out of 100.`;
  if (site.verdict === "known-phishing") {
    return renderMessage({
      tone: "tone-danger", mood: "alarmed", icon: "#i-alert", headline: "This is a known phishing website",
      text: `${host} is on Phish-i's list of phishing sites that imitate ${like}. ${score} Do not enter passwords or payment details here.`,
    });
  }
  if (site.verdict === "likely-impersonation" || site.verdict === "possible-impersonation") {
    const danger = site.riskScore >= 75;
    return renderMessage({
      tone: danger ? "tone-danger" : "tone-caution", mood: danger ? "alarmed" : "wary", icon: danger ? "#i-alert" : "#i-caution",
      headline: danger ? "This website may be fake" : "Be careful with this website",
      text: `${host} looks like ${like}, but it is a different website. ${score} Type the address of the site you meant yourself.`,
    });
  }
  if (site.verdict === "trusted-domain") {
    return renderMessage({
      tone: "tone-safe", mood: "happy", water: true, icon: "#i-ok", headline: "No fake-website signs found",
      text: `${host} is a well-known website. ${score}`,
    });
  }
  return renderMessage({ // no-match-found
    mood: "happy", water: true, headline: "No lookalike found",
    text: `${host} does not look like a well-known website. That alone does not make it safe.`,
  });
}

function renderSwitches(settings, signedIn) {
  document.querySelector(".popup").classList.toggle("off", !settings.enabled);
  document.querySelector("[data-master-label]").textContent = settings.enabled ? "Protection is on" : "Protection is off";
  for (const button of document.querySelectorAll("[data-setting]")) {
    const key = button.dataset.setting;
    const needsSignIn = key === "email" && !signedIn;
    // The fake website check shows "Coming soon" while DOMAIN_DETECTION_READY is false.
    const soon = button.hasAttribute("data-soon") && !(key === "website" && DOMAIN_DETECTION_READY);
    button.setAttribute("aria-checked", String(settings[key] && !needsSignIn && !soon));
    button.disabled = soon || (key !== "enabled" && (!settings.enabled || needsSignIn));
  }
  document.querySelector("[data-soon-hint]").hidden = DOMAIN_DETECTION_READY;
  document.querySelector("[data-email-hint]").hidden = signedIn;
  document.querySelector("[data-account]").hidden = !signedIn;
}

// David's tracker blocking (trackers/background.js) is on only while protection and "Block trackers"
// are both on. TOGGLE_BLOCKING is idempotent, so the popup re-applies it every time it renders.
async function syncTrackerBlocking(settings) {
  const enabled = settings.enabled && settings.trackers;
  const res = await chrome.runtime.sendMessage({ type: "TOGGLE_BLOCKING", enabled }).catch(() => null);
  if (res?.enabled !== enabled) console.warn("[Phish-i] Tracker blocking did not change:", res);
}

// "Trackers blocked" is a running total over the tabs that are still open (trackers/background.js
// keeps { [tabId]: count } in session storage under TRACKER_TOTALS_KEY and drops a tab's count when
// it closes). The section shows while protection and "Block trackers" are on and the total is above 0.
// The dropdown under it lists the trackers found on the page open in this tab.
const TRACKER_TOTALS_KEY = "phishiTrackerTotals";
const sumTotals = (totals) => Object.values(totals ?? {}).reduce((sum, n) => sum + n, 0);
let trackerTabId = null;
const showTrackerCount = (count) => {
  document.querySelector("[data-tracker-count]").textContent = count.toLocaleString();
};
async function readTrackerTotal() {
  const { [TRACKER_TOTALS_KEY]: totals = {} } = await chrome.storage.session.get(TRACKER_TOTALS_KEY);
  return sumTotals(totals);
}

// The dropdown under "Trackers blocked": which trackers were found on this page. Only the items are
// replaced, so an open dropdown stays open when a new tracker arrives. Tracker fields are never innerHTML.
const showTrackerList = (trackers) => {
  const drop = document.querySelector("[data-tracker-drop]");
  drop.hidden = !trackers.length; // nothing to open when none were found
  drop.querySelector("[data-page-count]").textContent = trackers.length ? ` (${trackers.length})` : "";
  drop.querySelector(".tracker-list").replaceChildren(...trackers.map((t) => {
    const li = document.createElement("li");
    li.className = "tracker-item";
    li.innerHTML = `<span class="t-main"><b data-entity></b><small data-why></small><code data-domain></code></span><span class="cat"></span>`;
    li.querySelector("[data-entity]").textContent = t.entity;
    li.querySelector("[data-why]").textContent = t.explanation;
    li.querySelector("[data-domain]").textContent = t.domain;
    li.querySelector(".cat").textContent = t.category;
    return li;
  }));
};
async function renderTrackers(settings) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  trackerTabId = tab?.id ?? null;
  const total = settings.enabled && settings.trackers ? await readTrackerTotal() : 0;
  document.querySelector("[data-trackers]").hidden = total === 0; // nothing blocked in any open tab
  if (total === 0) return;
  showTrackerCount(total);
  // The list is for the page in this tab; pages that are not websites (chrome://) have none.
  const website = /^https?:/.test(tab?.url ?? "");
  const report = website
    ? await chrome.runtime.sendMessage({ type: "GET_TAB_TRACKERS", tabId: tab.id }).catch(() => null)
    : null;
  showTrackerList(report && !report.sitePaused ? report.trackers ?? [] : []);
}

// The total changes whenever the worker blocks a tracker or a tab with trackers closes, even while
// the popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes[TRACKER_TOTALS_KEY]) getSettings().then(renderTrackers);
});
// David's module also sends TRACKERS_UPDATED for the tab's own list.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "TRACKERS_UPDATED" && message.tabId === trackerTabId) {
    getSettings().then(renderTrackers); // refreshes the list under the total
  }
});

// Renders can overlap (each storage change starts one); only the newest may draw, so a slower
// earlier render never puts an old state back on screen.
let renderGen = 0;
async function render() {
  const gen = ++renderGen;
  const [settings, status] = await Promise.all([getSettings(), send("phishi:status")]);
  if (gen !== renderGen) return;
  const signedIn = !!status?.data?.signedIn;
  renderSwitches(settings, signedIn);
  await syncTrackerBlocking(settings);
  if (gen !== renderGen) return;
  await renderTrackers(settings);
  if (gen !== renderGen) return;

  if (!settings.enabled) {
    return renderMessage({
      tone: "tone-caution", mood: "asleep", water: true, icon: "#i-caution",
      headline: "You are not protected",
      text: "Phish-i will not warn you about phishing emails, fake websites or trackers.",
      action: "Wake up Phish-i", onAction: () => setSettings({ enabled: true }).then(render),
    });
  }
  // A website tab shows its website check (it doesn't need Gmail sign-in).
  const site = await currentWebsite(settings);
  if (gen !== renderGen) return;
  if (site) return renderWebsite(site);
  if (!signedIn) {
    return renderMessage({
      mood: "curious", headline: "Sign in to check your Gmail",
      text: "Phish-i gets read-only access. It cannot send, change or delete your email.",
      action: "Sign in with Google", onAction: signIn,
    });
  }
  if (!settings.email) {
    return renderMessage({
      mood: "curious", water: true, headline: "The email check is off",
      text: "Turn on “Phishing email check” below to check the emails you open.",
    });
  }
  const { gmail, email } = await currentEmail();
  if (gen !== renderGen) return;
  if ((email?.state === "result" || email?.state === "unavailable") && email.result?.risk) return renderEmail(email.result);
  if (email?.state === "pending") {
    return renderMessage({ mood: "curious", water: true, headline: "Checking this email…", text: "Phish-i is reading the email you opened." });
  }
  if (email?.state === "error") {
    return renderMessage({
      tone: "tone-caution", mood: "curious", water: true, icon: "#i-caution",
      headline: "Phish-i couldn't check this email",
      text: "Something went wrong, so there is no score. Open the email again to retry.",
    });
  }
  renderMessage({
    mood: "happy", water: true, headline: gmail ? "Open an email to check it" : "Go to Gmail to check an email",
    text: "Phish-i checks each email when you open it in Gmail.",
  });
}

document.addEventListener("click", async (event) => {
  const toggle = event.target.closest("[data-setting]");
  if (toggle && !toggle.disabled) {
    await setSettings({ [toggle.dataset.setting]: toggle.getAttribute("aria-checked") !== "true" });
    render();
  }
  if (event.target.closest("[data-sign-out]")) {
    await send("phishi:signOut");
    render();
  }
});

// Replay the reasons each time the panel opens, so they arrive one by one again.
document.addEventListener("toggle", (event) => {
  if (!event.target.matches?.(".why") || !event.target.open) return;
  for (const li of event.target.querySelectorAll(".list li")) { li.style.animation = "none"; li.offsetWidth; li.style.animation = ""; }
}, true);

// The website check for this tab finishes (or starts again) while the popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && shownTabId !== null && changes[`tab_${shownTabId}`]) render();
});

// The open email changes, or its check finishes, while the popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  const change = area === "session" && changes[EMAIL_BY_TAB_KEY];
  if (!change) return;
  // Only what the popup shows counts (not the report counter), so an open "See why" isn't
  // collapsed by a re-render that changes nothing.
  const entry = (value) => {
    const e = value?.[shownTabId];
    return JSON.stringify(e ? [e.state, e.messageId, e.result?.analyzedAt ?? null] : null);
  };
  if (entry(change.oldValue) !== entry(change.newValue)) render();
});

render();

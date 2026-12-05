import { buildScene } from "./scene.js";
import { LEVELS } from "../scoring/levels.js";
import { EMAIL_BY_TAB_KEY, GMAIL_ORIGIN, shownLevel } from "../gmail/badge.js";
import { getSettings, setSettings } from "../settings.js";
import { DOMAIN_DETECTION_READY } from "../config.js";

// How each risk level looks. The fish mood and the hook repeat the level for people who do not read the number.
const LOOK = {
  low: { tone: "tone-safe", mood: "happy", icon: "#i-ok", headline: "No warning signs found", colour: "var(--g-green)" },
  careful: { tone: "tone-caution", mood: "wary", bait: "high", icon: "#i-caution", headline: "Be careful with this email", colour: "var(--level-yellow)" },
  danger: { tone: "tone-danger", mood: "alarmed", bait: "low", icon: "#i-alert", headline: "This email looks like phishing", colour: "var(--level-red)" },
};

// Advice for the strongest reason. The first match wins, so the list is in order of importance.
const ADVICE = [
  [["doubleExtension", "dangerousAttachment", "macroAttachment", "htmlAttachment"], "Do not open the attachment."],
  [["credentialRequest"], "Do not enter your password from a link in this email."],
  [["moneyRequest"], "Before you pay, call or text the person on a number you already know."],
  [["lookalikeLink", "linkTextMismatch", "lookalikeSender", "displayNameBrandSpoof"], "Do not click its links. Type the website address into the address bar yourself."],
];
const GENERAL_ADVICE = "Do not click its links or open attachments until you are sure who sent it.";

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

function renderEmail(result) {
  const { score } = result.risk;
  const level = shownLevel(result.risk); // a rules-only result shows at most "careful"
  const look = LOOK[level.name];
  const root = clone("email-verdict");
  root.classList.add(look.tone);
  scene(root, look);
  root.querySelector("[data-icon]").setAttribute("href", look.icon);
  root.querySelector("[data-headline]").textContent = look.headline;
  root.querySelector("[data-name]").textContent = result.from.name ? `“${result.from.name}”` : "";
  root.querySelector("[data-address]").textContent = result.from.address;
  gauge(root.querySelector(".gauge"), score, level);
  if (result.risk.source === "rules") {
    const note = root.querySelector("[data-note]");
    note.hidden = false;
    note.textContent = "The email model didn't run — this is a rules-only check.";
  }

  const list = root.querySelector(".list");
  if (level.name === "low") {
    root.querySelector("[data-why-label]").textContent = "See what Phish-i checked";
    for (const line of checks(result)) list.append(item("#i-check", line));
    for (const reason of result.reasons) if (reason.category !== "model") list.append(item("#b-careful", reason.title));
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "Phish-i can miss some phishing. If the email asks for something unusual, check with the sender another way.";
    list.after(note);
  } else {
    root.querySelector("[data-why-label]").textContent = "See why";
    const reasons = result.reasons.filter((r) => r.category !== "model").slice(0, 3);
    if (!reasons.length) list.append(item("#b-danger", "The wording is like phishing emails that Phish-i has seen."));
    for (const reason of reasons) list.append(item(reason.weight >= 0.3 ? "#b-danger" : "#b-careful", reason.title));
    const ids = new Set(result.reasons.map((r) => r.id));
    const advice = ADVICE.find(([match]) => match.some((id) => ids.has(id)))?.[1] ?? GENERAL_ADVICE;
    list.append(item("#i-arrow", advice, true));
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

function renderSwitches(settings, signedIn) {
  document.querySelector(".popup").classList.toggle("off", !settings.enabled);
  document.querySelector("[data-master-label]").textContent = settings.enabled ? "Protection is on" : "Protection is off";
  for (const button of document.querySelectorAll("[data-setting]")) {
    const key = button.dataset.setting;
    const needsSignIn = key === "email" && !signedIn;
    // The fake website check stays "Coming soon" until Caroline's detector replaces its placeholder.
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

async function render() {
  const [settings, status] = await Promise.all([getSettings(), send("phishi:status")]);
  const signedIn = !!status?.data?.signedIn;
  renderSwitches(settings, signedIn);
  await syncTrackerBlocking(settings);

  if (!settings.enabled) {
    return renderMessage({
      tone: "tone-caution", mood: "asleep", water: true, icon: "#i-caution",
      headline: "You are not protected",
      text: "Phish-i will not warn you about phishing emails, fake websites or trackers.",
      action: "Wake up Phish-i", onAction: () => setSettings({ enabled: true }).then(render),
    });
  }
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

// The open email changes, or its check finishes, while the popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  const change = area === "session" && changes[EMAIL_BY_TAB_KEY];
  if (!change) return;
  const entry = (value) => JSON.stringify(value?.[shownTabId] ?? null);
  if (entry(change.oldValue) !== entry(change.newValue)) render();
});

render();

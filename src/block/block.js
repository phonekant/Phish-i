import { buildScene } from "../popup/scene.js";
import { ALLOWED_KEY } from "./guard.js";
import { getRegistrableDomain } from "../../domains/backend/publicSuffix.js";

const $ = (selector) => document.querySelector(selector);
const params = new URL(location.href).searchParams;
const blockedURL = params.get("url") ?? "";
const scene = $(".scene");
let hostname = "";
try { hostname = new URL(blockedURL).hostname; } catch {}

// Splits two addresses into the same start, the different middle and the same end.
function split(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [a.slice(0, start), a.slice(start, a.length - end), a.slice(a.length - end)];
}

function showDomain(element, [before, changed, after]) {
  const mark = document.createElement("mark");
  mark.textContent = changed;
  element.replaceChildren(before, ...(changed ? [mark] : []), after);
}

function reason(text, icon = "b-danger", todo = false) {
  const li = document.createElement("li");
  if (todo) li.className = "todo";
  li.innerHTML = `<svg width="18" height="18"><use href="#${icon}"/></svg><span></span>`;
  li.querySelector("span").textContent = text;
  li.style.setProperty("--i", $("[data-reasons]").children.length);
  $("[data-reasons]").append(li);
}

async function render() {
  const tab = await chrome.tabs.getCurrent();
  const key = `tab_${tab?.id}`;
  const { [key]: result } = await chrome.storage.session.get(key);
  const known = result?.url === blockedURL ? result : null;
  if (Number.isFinite(known?.riskScore)) {
    const score = $("[data-risk-score]");
    score.textContent = `Website risk score: ${known.riskScore}/100`;
    score.hidden = false;
  }
  // The guard gives the well-known website that this page copies; the result can also list others.
  const real = params.get("real") || known?.impersonatedDomains?.[0];

  $("[data-go]").textContent = `Yes, continue to ${hostname || "this website"}`;
  if (real) {
    $("[data-title]").textContent = `This website is not ${real}`;
    $("[data-compare]").hidden = false;
    const fakeParts = split(hostname, real);
    const realParts = split(real, hostname);
    showDomain($("[data-real]"), realParts);
    showDomain($("[data-fake]"), fakeParts);
    if (realParts[1].length === 1 && fakeParts[1].length === 1) {
      $("[data-hint]").hidden = false;
      $("[data-hint]").innerHTML = "<b></b> is changed to <b></b>.";
      const [from, to] = $("[data-hint]").querySelectorAll("b");
      from.textContent = realParts[1];
      to.textContent = fakeParts[1];
    }
    $("[data-real-link]").hidden = false;
    $("[data-real-link]").textContent = `Go to the real ${real}`;
  }

  const issues = known?.detectedIssues ?? [];
  if (issues.includes("Known phishing domain")) reason("This address is on a list of known phishing websites.");
  // Caroline's detector names each issue "<kind>: <detail>" (domains/backend/detector.js).
  const has = (kind) => issues.some((issue) => issue.startsWith(kind));
  if (has("Homographsquatting")) reason(`Some letters in the address look the same as in ${real}, but they are different characters.`);
  if (has("Custom visual lookalike")) reason(`The address uses the number 0 in place of the letter o, so it looks like ${real}.`);
  if (has("Typosquatting")) reason(`The address is almost the same as ${real}.`);
  if (has("Levelsquatting")) reason(`The address starts with ${real}, but the website that owns it is ${getRegistrableDomain(hostname)}.`);
  if (has("Combosquatting")) reason(`The address adds words to the name ${real}. A different person can own an address like this.`);
  if (!issues.length) reason("The Phish-i website check found that this address may be fake.");
  if (real) reason(`To visit ${real}, type it into the address bar yourself.`, "i-arrow", true);
}

buildScene(scene);
render();

function goBack() {
  // One step back is the fake website, which would be blocked again. Two steps back is the page before it.
  if (history.length > 2) history.go(-2);
  else chrome.tabs.update({ url: "chrome://newtab/" });
}

function resetChoice() {
  $("[data-confirm]").hidden = true;
  $("[data-continue]").hidden = false;
}

document.addEventListener("click", async (event) => {
  const target = event.target;
  if (target.closest("[data-continue]")) {
    $("[data-confirm]").hidden = false;
    target.closest("[data-continue]").hidden = true;
  }
  if (target.closest("[data-cancel]")) resetChoice();
  if (target.closest("[data-real-link]")) {
    location.href = `https://${$("[data-real]").textContent}/`;
  }
  if (target.closest("[data-go]")) {
    const { [ALLOWED_KEY]: allowed = [] } = await chrome.storage.session.get(ALLOWED_KEY);
    await chrome.storage.session.set({ [ALLOWED_KEY]: [...new Set([...allowed, hostname])] });
    location.replace(blockedURL);
  }
  if (target.closest("[data-safe]")) {
    // The hook is reeled up and the fish relaxes before the tab leaves, so the safe choice feels like a reward
    $("[data-choices]").hidden = true;
    $("[data-continue]").hidden = true;
    $("[data-confirm]").hidden = true;
    scene.querySelector(".hook")?.classList.add("leaving");
    setTimeout(() => { $(".stage").classList.add("calm"); delete scene.dataset.bait; scene.dataset.mood = "happy"; buildScene(scene); }, 650);
    setTimeout(goBack, 1300);
  }
});

// Replay the reasons each time the panel opens, so they arrive one by one again
document.addEventListener("toggle", (event) => {
  if (!event.target.matches?.(".why") || !event.target.open) return;
  for (const li of event.target.querySelectorAll(".list li")) { li.style.animation = "none"; li.offsetWidth; li.style.animation = ""; }
}, true);

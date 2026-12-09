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

function explain(reason, real) {
  switch (reason) {
    case "known-phishing":
      return "This address is on a list of known phishing websites. Phishing websites try to trick people into giving away personal information.";
    case "lookalike-letters":
      return `Some characters in this address look like the ones in ${real}, making it easy to mistake for the real site.`;
    case "misleading-address": {
      const owner = getRegistrableDomain(hostname) ?? hostname;
      return `This address starts with ${real}, but it belongs to a different domain, ${owner}.`;
    }
    case "similar-spelling":
      return `This address is spelled almost the same as ${real}. A small spelling change can send you to a different website.`;
    case "brand-with-extra-words":
      return `This address adds extra words to the name of ${real}, which can make it look like an official website.`;
    case "lookalike-number":
      return `This address uses the number 0 in place of the letter o, making it look like ${real}.`;
    default:
      return real ? `Phish-i stopped this page because its address may be trying to imitate ${real}.` : "";
  }
}

async function render() {
  const scoreParam = params.get("score");
  let score = scoreParam ? Number(scoreParam) : NaN;
  let reason = params.get("reason");
  let real = params.get("real");
  if (!Number.isFinite(score) || !reason) {
    // Warnings opened before the URL carried the result can still use their matching tab result.
    const tab = await chrome.tabs.getCurrent();
    const key = `tab_${tab?.id}`;
    const { [key]: result } = await chrome.storage.session.get(key);
    if (result?.url === blockedURL) {
      if (!Number.isFinite(score)) score = result.riskScore;
      if (!reason && result.verdict === "known-phishing") reason = result.verdict;
      real ||= result.impersonatedDomains?.[0];
    }
  }
  if (Number.isFinite(score) && score >= 0 && score <= 100) {
    const scoreLabel = $("[data-risk-score]");
    scoreLabel.textContent = `Website risk score: ${score} out of 100`;
    scoreLabel.hidden = false;
  }
  if (real || reason === "known-phishing") $("[data-reason]").textContent = explain(reason, real);

  $("[data-go]").textContent = `Yes, continue to ${hostname || "this website"}`;
  if (reason === "known-phishing") $("[data-title]").textContent = "This is a known phishing website";
  if (real) {
    if (reason !== "known-phishing") $("[data-title]").textContent = `This website is not ${real}`;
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
  }

  const destinations = new Set([real, ...params.getAll("alternative")]);
  const links = [];
  for (const domain of destinations) {
    if (!domain || domain === hostname || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(domain)) continue;
    const link = document.createElement("a");
    link.className = "btn btn-quiet btn-lg";
    link.dataset.realLink = "";
    link.href = `https://${domain}/`;
    link.textContent = `Go to ${domain}`;
    links.push(link);
  }

  const [primaryLink, ...alternativeLinks] = links;
  const more = $("[data-more-destinations]");
  if (primaryLink) more.before(primaryLink);
  if (alternativeLinks.length) {
    $("[data-alternative-links]").append(...alternativeLinks);
    more.hidden = false;
  }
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

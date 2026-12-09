import { buildScene } from "./scene.js";

export function scene(root, { mood, bait, water = false }, templates = document) {
  const element = root.querySelector(".scene");
  element.dataset.mood = mood;
  if (bait) {
    element.dataset.bait = "mail";
    if (bait === "high") element.dataset.baitHeight = "high";
  }
  element.classList.toggle("water", water);
  buildScene(element, templates);
}

export function messageCard({ tone = "tone-neutral", mood, water, icon, headline, text, score, action, onAction, loading = false }, templates = document) {
  const root = templates.querySelector("#message-verdict").content.firstElementChild.cloneNode(true);
  root.classList.add(tone);
  scene(root, { mood, water }, templates);
  const use = root.querySelector("[data-icon]");
  const svg = use.closest("svg");
  if (icon) {
    const symbol = templates.querySelector(icon);
    svg.setAttribute("viewBox", symbol.getAttribute("viewBox"));
    use.replaceWith(...Array.from(symbol.childNodes, (node) => node.cloneNode(true)));
  } else {
    svg.remove();
  }
  const heading = root.querySelector("[data-headline]");
  heading.textContent = headline;
  if (loading) {
    const dots = document.createElement("span");
    dots.className = "loading-dots";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<i>.</i><i>.</i><i>.</i>";
    heading.append(dots);
  }
  root.querySelector("[data-text]").textContent = text;
  if (Number.isFinite(score)) {
    root.classList.add("website-verdict");
    const scoreRow = root.querySelector("[data-website-score]");
    scoreRow.querySelector("[data-score]").textContent = score;
    scoreRow.hidden = false;
    if (tone === "tone-caution") root.prepend(scoreRow);
    root.append(root.querySelector(".scene"));
  }
  if (action) {
    root.querySelector("[data-actions]").hidden = false;
    const button = root.querySelector("[data-action]");
    button.textContent = action;
    button.addEventListener("click", () => onAction(button));
  }
  return root;
}

// Describe the detector result for both the toolbar and the on-page warning.
export function websiteMessage(site) {
  const host = site.hostname;
  if (site.status === "analyzing") {
    return { mood: "curious", water: true, loading: true, headline: "Checking this website", text: `Phish-i is comparing ${host} with well-known websites.` };
  }
  if (site.status !== "complete") {
    return {
      tone: "tone-caution", mood: "curious", water: true, icon: "#i-caution",
      headline: "Phish-i couldn't check this website",
      text: `Something went wrong, so there is no result for ${host}. Reload the page to try again.`,
    };
  }
  const like = (site.impersonatedDomains ?? []).slice(0, 2).join(" or ") || "a well-known website";
  const score = site.riskScore;
  if (site.verdict === "known-phishing") {
    return {
      tone: "tone-danger", mood: "alarmed", icon: "#i-alert", headline: "This is a known phishing website",
      score, text: `${host} is on Phish-i's list of phishing sites that imitate ${like}. Do not enter passwords or payment details here.`,
    };
  }
  if (site.verdict === "likely-impersonation" || site.verdict === "possible-impersonation") {
    const danger = site.riskScore >= 75;
    return {
      tone: danger ? "tone-danger" : "tone-caution", mood: danger ? "alarmed" : "wary", icon: danger ? "#i-alert" : "#i-caution",
      headline: danger ? "This website may be fake" : "Be careful with this website",
      score, text: `${host} looks like ${like}, but it is a different website. Check the address carefully before continuing.`,
    };
  }
  if (site.verdict === "trusted-domain") {
    return {
      tone: "tone-safe", mood: "happy", icon: "#i-ok", headline: "No fake-website signs found",
      score, text: `${host} is a well-known website.`,
    };
  }
  return { // no-match-found
    tone: "tone-safe", mood: "happy", icon: "#i-ok", headline: "No lookalike found",
    score, text: `Phish-i found no lookalike for ${host}. This check only looks for signs of website impersonation.`,
  };
}

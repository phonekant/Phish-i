// Rendering for Maggie's Phish-i popup. Data comes from ./data.js; this file only renders.
// Every string that comes from a website, tracker list or email is set with textContent.

import { DOMAIN_DETECTION_READY } from "../../../src/config.js";
import * as data from "./data.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};

let currentTab = null;
let currentHostname = "";

// ---------------- Website card (Caroline) ----------------
const SITE_CLASSES = ["status-safe", "status-caution", "status-danger", "status-neutral"];
const LEVEL_VIEW = {
  low: { cls: "status-safe", heading: "This Website Looks Safe" },
  medium: { cls: "status-caution", heading: "Be Careful on This Website" },
  high: { cls: "status-danger", heading: "Possible Fake Website" },
};
const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;

function tabHostname(tab) {
  try {
    const url = new URL(tab?.url ?? "");
    return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : "";
  } catch {
    return "";
  }
}

function setSiteCard({ cls = "status-neutral", score = "—", heading, domain = "" }) {
  const box = $("site-status-box");
  box.classList.remove(...SITE_CLASSES);
  box.classList.add(cls);
  $("privacy-score").textContent = score;
  $("status-heading").textContent = heading;
  $("current-domain").textContent = domain;
}

function hideRedirectCard() {
  $("redirect-card").classList.add("hidden");
  $("official-site-link").removeAttribute("href");
}

/** Renders the website card and returns the bullet lines for the summary list. */
function renderSite(result, loadError) {
  const domain = result?.hostname || tabHostname(currentTab);
  hideRedirectCard();

  // Caroline's detectSpoofing() is still a placeholder (it says "high risk" for every site), so
  // none of its output is shown until src/config.js DOMAIN_DETECTION_READY is set to true.
  if (!DOMAIN_DETECTION_READY) {
    setSiteCard({ heading: "Website impersonation check: not active yet", domain });
    return ["Website impersonation check: not active yet."];
  }
  if (loadError) {
    setSiteCard({ heading: "Couldn't load the website check", domain });
    return [`Website check: ${loadError.message}`];
  }
  if (!result) {
    setSiteCard({ heading: "This page wasn't checked", domain });
    return ["Website check: no result for this page. Only web pages (http/https) are checked."];
  }
  if (result.status === "analyzing") {
    setSiteCard({ score: "…", heading: "Checking this website…", domain });
    return ["Website check: in progress."];
  }
  if (result.status === "error") {
    setSiteCard({ heading: "Couldn't check this website", domain });
    return [`Website check: ${result.error || "Unable to analyze this domain."}`];
  }

  const view = LEVEL_VIEW[result.riskLevel];
  setSiteCard({
    cls: view?.cls ?? "status-neutral",
    score: Number.isFinite(result.riskScore) ? String(result.riskScore) : "—",
    heading: view?.heading ?? "Website check complete",
    domain,
  });
  if (result.suggestedDomain && HOSTNAME_RE.test(result.suggestedDomain)) {
    $("official-site-link").href = `https://${result.suggestedDomain}/`;
    $("redirect-card").classList.remove("hidden");
  }
  const lines = [];
  if (result.explanation) lines.push(result.explanation);
  for (const issue of result.detectedIssues ?? []) lines.push(`Website check: ${issue}`);
  return lines.length ? lines : ["Website check: complete."];
}

// ---------------- Trackers (David) ----------------
function renderTrackers(report, loadError) {
  const globalToggle = $("toggle-global");
  const siteToggle = $("toggle-site");
  const list = $("tracker-list");
  list.replaceChildren();

  if (!report) {
    $("tracker-summary").textContent = `Tracker data unavailable${loadError ? `: ${loadError.message}` : "."}`;
    globalToggle.disabled = siteToggle.disabled = true;
    return "Tracker data unavailable.";
  }

  currentHostname = report.hostname || "";
  $("tracker-summary").textContent = report.summaryText;
  globalToggle.disabled = false;
  globalToggle.checked = report.globalEnabled;
  siteToggle.checked = report.sitePaused;
  siteToggle.disabled = !currentHostname;
  $("site-pause-label").textContent = currentHostname ? `Pause blocking on ${currentHostname}` : "Pause blocking on this site";

  for (const t of report.trackers ?? []) {
    const li = el("li");
    const name = el("strong", t.entity);
    li.append(name, ` · ${t.category}`, el("div", `${t.explanation} (${t.domain})`, "email-line"));
    list.append(li);
  }
  return report.summaryText;
}

// ---------------- Gmail (Eddy, with Phone's model as the verdict) ----------------
function renderGmailStatus(signedIn) {
  $("gmail-status").textContent = signedIn
    ? "Connected to Gmail. Open any email to scan it."
    : "Connect your Gmail so Phish-i can check emails for phishing. It only reads; it never sends or deletes.";
  const btn = $("gmail-toggle");
  btn.textContent = signedIn ? "Disconnect Gmail" : "Connect Gmail";
  btn.dataset.signedIn = String(signedIn);
  btn.hidden = false;
}

function renderRecent(recent = []) {
  const box = $("recent-emails");
  box.replaceChildren();
  if (!recent.length) {
    box.append(el("p", "No emails analyzed yet. Open an email in Gmail."));
    return;
  }
  box.append(el("p", "Recently analyzed:"));
  for (const r of recent) {
    const item = el("details", null, "email-item");
    const subject = r.subject || "(no subject)";
    const model = r.model;
    // Heading = the model's verdict (Phone's classifier). Never the rules score.
    const summary = el("summary", model?.available
      ? `Model ${model.score}/100 · ${model.warning ? "Phishing warning" : "No warning"} — ${subject}`
      : `Model unavailable — ${subject}`);
    if (model?.warning) summary.classList.add("email-verdict-warning");
    item.append(summary);

    const rules = r.rules ?? { score: r.score, reasons: r.reasons ?? [], trust: r.trust ?? [] };
    const lines = [
      model?.available
        ? `Email model: ${model.score}/100; warning threshold ${model.threshold}. Higher means more phishing risk. This is a model score, not a probability.`
        : r.classifierError || "The email model is unavailable. No model verdict was produced for this email.",
      `Rules-only score (for comparison, not used for the verdict): ${rules.score}/100.`,
      `From: ${r.from?.name ? `${r.from.name} ` : ""}<${r.from?.address ?? ""}>`,
      `Reply-To: ${r.parsed?.replyTo ?? "(same)"}`,
      `SPF ${r.parsed?.auth?.spf} · DKIM ${r.parsed?.auth?.dkim} · DMARC ${r.parsed?.auth?.dmarc}`,
      `Links: ${r.parsed?.links} · Attachments: ${r.parsed?.attachments}`,
      ...(rules.reasons ?? []).map((x) => `• Rule: ${x.title}`),
      ...(rules.trust ?? []).map((t) => `✓ ${t}`),
    ];
    for (const text of lines) item.append(el("div", text, "email-line"));
    box.append(item);
  }
}

// ---------------- Loading ----------------
async function loadSiteAndTrackers() {
  currentTab = await data.getActiveTab().catch(() => null);
  const [site, trackers] = await Promise.allSettled([
    data.getSiteResult(),
    currentTab?.id != null ? data.getTrackers(currentTab.id) : Promise.reject(new Error("No active tab.")),
  ]);
  const siteLines = renderSite(site.value ?? null, site.status === "rejected" ? site.reason : null);
  const trackerLine = renderTrackers(trackers.value ?? null, trackers.status === "rejected" ? trackers.reason : null);

  const bullets = $("summary-bullets");
  bullets.replaceChildren(...[...siteLines, trackerLine].map((t) => el("li", t)));
}

async function loadGmail() {
  const [status, recent] = await Promise.allSettled([data.gmailStatus(), data.getRecentEmails()]);
  if (status.status === "fulfilled") renderGmailStatus(status.value);
  else $("gmail-status").textContent = `Couldn't reach the Gmail module: ${status.reason.message}`;
  renderRecent(recent.value ?? []);
}

function wireControls() {
  $("toggle-global").addEventListener("change", async (e) => {
    await data.setBlockingEnabled(e.target.checked).catch(() => {});
    loadSiteAndTrackers();
  });
  $("toggle-site").addEventListener("change", async (e) => {
    if (!currentHostname) return;
    await data.setSitePaused(currentHostname, e.target.checked).catch(() => {});
    loadSiteAndTrackers();
  });
  data.onTrackersUpdated((tabId) => {
    if (tabId === currentTab?.id) loadSiteAndTrackers();
  });

  $("gmail-toggle").addEventListener("click", async () => {
    const btn = $("gmail-toggle");
    $("gmail-error").textContent = "";
    btn.disabled = true;
    const res = await (btn.dataset.signedIn === "true" ? data.gmailSignOut() : data.gmailSignIn())
      .catch((error) => ({ ok: false, error: error.message }));
    btn.disabled = false;
    if (res?.ok) renderGmailStatus(res.data.signedIn);
    else $("gmail-error").textContent = res?.error ?? "Something went wrong.";
  });
  data.onRecentEmailsChanged(renderRecent);

  // "Refresh Report" re-reads the latest results; it does not start a new scan.
  $("scan-again-btn").addEventListener("click", async () => {
    const btn = $("scan-again-btn");
    btn.disabled = true;
    await Promise.allSettled([loadSiteAndTrackers(), loadGmail()]);
    btn.disabled = false;
    const status = $("scan-status");
    status.textContent = `Report refreshed at ${new Date().toLocaleTimeString()}.`;
    status.classList.remove("hidden");
  });
}

wireControls();
loadSiteAndTrackers();
loadGmail();

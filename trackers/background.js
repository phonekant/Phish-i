let entityMap = {};

// Dynamic rule ID offset for per-site allowlist rules (keeps clear of static rule IDs)
const ALLOWLIST_RULE_OFFSET = 100000;

async function loadEntityMap() {
  try {
    // Phish-i integration: the combined extension loads from the repo root, where this file is
    // trackers/data/...; the standalone trackers/manifest.json loads from trackers/, where it is data/...
    let response = await fetch(chrome.runtime.getURL("trackers/data/entity_map.json")).catch(() => null);
    if (!response?.ok) response = await fetch(chrome.runtime.getURL("data/entity_map.json"));
    entityMap = await response.json();
  } catch (err) {
    console.error("Failed to load entity_map.json:", err);
  }
}

loadEntityMap();

// Running total of trackers blocked: kept per tab in session storage as { [tabId]: count }. A tab's
// count mirrors its current page's tracker list and is dropped when the tab navigates or closes,
// so the total always equals the sum of active trackers across open tabs.
// Every read-modify-write of the tracker storage runs through one queue, so two trackers found at
// the same moment can't overwrite each other (that made the total and the page list disagree).
const TOTALS_KEY = "phishiTrackerTotals";
let queue = Promise.resolve();
function serial(task) {
  const run = queue.then(task, task);
  queue = run.catch((err) => console.error("Tracker storage update failed:", err));
  return run;
}
const dropFromTotal = (tabId) => serial(async () => {
  const { [TOTALS_KEY]: totals = {} } = await chrome.storage.session.get(TOTALS_KEY);
  if (!(tabId in totals)) return;
  delete totals[tabId];
  await chrome.storage.session.set({ [TOTALS_KEY]: totals });
});

// Records one tracker for a tab: the page's list and the running total change together.
// Returns the page's new tracker count, or null when this tracker was already listed.
// Phish-i: tabs closed since the worker started. A tracker request that finishes after its tab
// closed must not put back the list and count that onRemoved dropped.
const closedTabs = new Set();
function recordTracker(tabId, match) {
  return serial(async () => {
    if (closedTabs.has(tabId)) return null;
    const key = `trackers_tab_${tabId}`;
    const { [key]: list = [], [TOTALS_KEY]: totals = {} } = await chrome.storage.session.get([key, TOTALS_KEY]);
    if (list.some((item) => item.domain === match.domain)) return null;
    list.push(match);
    totals[tabId] = list.length;
    await chrome.storage.session.set({ [key]: list, [TOTALS_KEY]: totals });
    return list.length;
  });
}
chrome.tabs.onRemoved.addListener((tabId) => {
  closedTabs.add(tabId);
  dropFromTotal(tabId);
  serial(() => chrome.storage.session.remove(`trackers_tab_${tabId}`));
});

function lookupTracker(hostname) {
  const parts = hostname.toLowerCase().split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join(".");
    if (entityMap[candidate]) {
      return { domain: candidate, ...entityMap[candidate] };
    }
  }
  return null;
}

function getBaseDomain(urlStr) {
  try {
    const hostname = new URL(urlStr).hostname;
    const parts = hostname.split(".");
    return parts.slice(-2).join(".");
  } catch {
    return "";
  }
}

// Compute UI-ready severity badge ("low" | "medium" | "high") and plain-language summary
function buildUiReport(tabId, trackers, globalEnabled, sitePaused, hostname) {
  const hasHighRisk = trackers.some(
    (t) => t.category === "Fingerprinting" || t.category === "Cryptomining"
  );

  let severity = "low";
  if (hasHighRisk || trackers.length >= 6) {
    severity = "high";
  } else if (trackers.length >= 1) {
    severity = "medium";
  }

  let summaryText = "No third-party trackers detected on this page.";
  if (!globalEnabled) {
    summaryText = "Tracker protection is currently turned off.";
  } else if (sitePaused) {
    summaryText = `Tracker blocking is paused on ${hostname}.`;
  } else if (trackers.length > 0) {
    const topEntities = [...new Set(trackers.map((t) => t.entity))].slice(0, 2).join(" and ");
    const remainder = trackers.length - 2;
    summaryText =
      remainder > 0
        ? `Blocked ${trackers.length} trackers, including ${topEntities} and ${remainder} more.`
        : `Blocked ${trackers.length} tracker${trackers.length > 1 ? "s" : ""} (${topEntities}).`;
  }

  return {
    tabId,
    hostname,
    globalEnabled,
    sitePaused,
    severity,      // Maps directly to Maggie's traffic-light UI ("low"=green, "medium"=yellow, "high"=red)
    summaryText,   // Plain-language sentence for non-technical users
    trackerCount: trackers.length,
    trackers
  };
}

// Deterministic rule ID from hostname for dynamic allowlisting
function getRuleIdForHost(hostname) {
  let hash = 0;
  for (let i = 0; i < hostname.length; i++) {
    hash = (hash * 31 + hostname.charCodeAt(i)) % 50000;
  }
  return ALLOWLIST_RULE_OFFSET + Math.abs(hash) + 1;
}

async function isSitePaused(hostname) {
  if (!hostname) return false;
  const rules = await chrome.declarativeNetRequest.getDynamicRules();
  const targetId = getRuleIdForHost(hostname);
  return rules.some((r) => r.id === targetId);
}

async function setSitePaused(hostname, pause) {
  const ruleId = getRuleIdForHost(hostname);
  if (pause) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [ruleId],
      addRules: [
        {
          id: ruleId,
          priority: 100,
          action: { type: "allowAllRequests" },
          condition: {
            requestDomains: [hostname],
            resourceTypes: ["main_frame", "sub_frame"]
          }
        }
      ]
    });
  } else {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [ruleId]
    });
  }
}

// Observe outgoing requests and log third-party trackers per tab
chrome.webRequest.onBeforeRequest.addListener(
  async (details) => {
    // Phish-i: do nothing while protection or "Block trackers" is off (settings set in the popup).
    const { phishiSettings: settings = {} } = await chrome.storage.local.get("phishiSettings");
    if (settings.enabled === false || settings.trackers === false) return;

    if (details.tabId < 0) return;

    const initiatorUrl = details.initiator || details.originUrl || details.documentUrl;
    if (!initiatorUrl) return;

    const targetBase = getBaseDomain(details.url);
    const pageBase = getBaseDomain(initiatorUrl);
    if (!targetBase || !pageBase || targetBase === pageBase) return;

    const targetHost = new URL(details.url).hostname;
    const match = lookupTracker(targetHost);
    if (!match) return;

    const pageCount = await recordTracker(details.tabId, match);
    if (pageCount !== null) {
      // Notify popup if it is currently open
      chrome.runtime.sendMessage({
        type: "TRACKERS_UPDATED",
        tabId: details.tabId,
        trackerCount: pageCount
      }).catch(() => {}); // Ignore error if popup is closed
    }
  },
  { urls: ["<all_urls>"] }
);

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading" && changeInfo.url) {
    serial(async () => {
      const { [TOTALS_KEY]: totals = {} } = await chrome.storage.session.get(TOTALS_KEY);
      delete totals[tabId];
      await chrome.storage.session.remove(`trackers_tab_${tabId}`);
      await chrome.storage.session.set({ [TOTALS_KEY]: totals });
    });
  }
});

// Unified message API for Maggie's UI & Eddy's Privacy Scorer
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_TAB_TRACKERS") {
    (async () => {
      // Phish-i: the tab can close before this runs. That is normal: answer with an empty list
      // so the popup's request finishes. Other failures are logged and answered with an error.
      const tab = await chrome.tabs.get(message.tabId).catch((error) => {
        if (/^No tab with id/.test(error?.message ?? "")) return null;
        throw error;
      });
      const hostname = tab?.url ? new URL(tab.url).hostname : "";
      const [stored, enabledRulesets, paused] = await Promise.all([
        chrome.storage.session.get(`trackers_tab_${message.tabId}`),
        chrome.declarativeNetRequest.getEnabledRulesets(),
        isSitePaused(hostname)
      ]);

      const trackers = tab ? stored[`trackers_tab_${message.tabId}`] || [] : [];
      const globalEnabled = enabledRulesets.includes("tracker_ruleset");
      sendResponse(buildUiReport(message.tabId, trackers, globalEnabled, paused, hostname));
    })().catch((error) => {
      console.error("GET_TAB_TRACKERS failed:", error);
      sendResponse({ error: String(error?.message ?? error) });
    });
    return true;
  }

  if (message.type === "TOGGLE_BLOCKING") {
    const update = message.enabled
      ? { enableRulesetIds: ["tracker_ruleset"] }
      : { disableRulesetIds: ["tracker_ruleset"] };

    chrome.declarativeNetRequest.updateEnabledRulesets(update).then(() => {
      sendResponse({ enabled: message.enabled });
    });
    return true;
  }

  if (message.type === "TOGGLE_SITE_PAUSE") {
    setSitePaused(message.hostname, message.paused).then(() => {
      sendResponse({ hostname: message.hostname, paused: message.paused });
    });
    return true;
  }
});

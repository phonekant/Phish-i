import { DOMAIN_DETECTION_READY } from "../config.js";
import { websiteMessage } from "../popup/message-card.js";
import { websiteBadgeLevel } from "../scoring/levels.js";
import { getSettings } from "../settings.js";
import { websiteToBlock } from "./guard.js";

const REQUEST_TYPE = "phishi:getWebsiteWarning";
const READY_TYPE = "phishi:websiteWarningReady";

function isYellow(result) {
  return result?.status === "complete" && websiteBadgeLevel(result.riskScore)?.name === "careful";
}

let assets;
function warningAssets() {
  assets ??= Promise.all(["src/popup/popup.html", "src/popup/popup.css"].map(async (path) => {
    const response = await fetch(chrome.runtime.getURL(path));
    if (!response.ok) throw new Error(`Could not load ${path}`);
    return response.text();
  })).catch((error) => {
    assets = undefined;
    throw error;
  });
  return assets;
}

async function warningFor(sender) {
  if (!DOMAIN_DETECTION_READY || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) ||
      !/^https?:\/\//.test(sender.url ?? "")) return null;
  const settings = await getSettings();
  if (!settings.enabled || !settings.website) return null;

  const key = `tab_${sender.tab.id}`;
  const { [key]: result } = await chrome.storage.session.get(key);
  if (!isYellow(result) || result.url !== sender.url || await websiteToBlock(result) !== null) return null;
  const [html, css] = await warningAssets();
  return { url: result.url, message: websiteMessage(result), html, css };
}

export function initWebsiteWarning() {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== REQUEST_TYPE) return false;
    warningFor(sender).then(respond, () => respond(null));
    return true;
  });
}

export function notifyWebsiteWarning(result) {
  if (!isYellow(result)) return;
  chrome.tabs.sendMessage(result.tabId, { type: READY_TYPE, url: result.url }, { frameId: 0 }).catch(() => {
    // The content script also requests the result when it starts, if the check finished first.
  });
}

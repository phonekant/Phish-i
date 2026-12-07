// Shows the real popup (src/popup/popup.html, popup.css and popup.js, unchanged) with the sample
// email, and opens "See why". Nothing of the popup is removed or redrawn.
// The fake `chrome` object stands in for the extension APIs that the popup calls.
import { EMAIL_BY_TAB_KEY, GMAIL_ORIGIN } from "../../src/gmail/badge.js";
import { SAMPLE_RESULT } from "./sample.js";

const TAB_ID = 7;
const store = {
  local: {},
  session: {
    [EMAIL_BY_TAB_KEY]: { [TAB_ID]: { pageId: "p", seq: 1, state: "result", messageId: "sample", result: SAMPLE_RESULT } },
    // Trackers blocked in all open tabs ({ [tabId]: count }), as David's worker saves them.
    phishiTrackerTotals: { [TAB_ID]: 2, 12: 9 },
  },
};
const area = (name) => ({
  get: async (keys) => {
    if (keys == null) return { ...store[name] };
    const out = {};
    for (const key of [].concat(keys)) if (key in store[name]) out[key] = store[name][key];
    return out;
  },
  set: async (values) => { Object.assign(store[name], values); },
  remove: async () => {},
});
const TRACKERS = [
  { entity: "Google", domain: "google-analytics.com", category: "Analytics", explanation: "Measures how you use the page" },
  { entity: "Google", domain: "doubleclick.net", category: "Advertising", explanation: "Shows and measures ads" },
];
globalThis.chrome = {
  storage: { local: area("local"), session: area("session"), onChanged: { addListener() {} } },
  tabs: { query: async () => [{ id: TAB_ID, url: `${GMAIL_ORIGIN}mail/u/0/#inbox/sample` }] },
  runtime: {
    getURL: (path) => path,
    onMessage: { addListener() {} },
    sendMessage: async (message) => {
      if (message.type === "phishi:status") return { ok: true, data: { signedIn: true } };
      if (message.type === "TOGGLE_BLOCKING") return { enabled: message.enabled };
      if (message.type === "GET_TAB_TRACKERS") return { tabId: message.tabId, trackerCount: TRACKERS.length, trackers: TRACKERS, sitePaused: false };
      return null;
    },
  },
};

// Load popup.html as it is: its styles, its markup, then its two scripts in the same order.
const html = await (await fetch("popup.html")).text();
const page = new DOMParser().parseFromString(html, "text/html");
for (const link of page.head.querySelectorAll('link[rel="stylesheet"]')) document.head.append(link.cloneNode());
const style = document.createElement("style");
style.textContent = `
  html, body { overflow: hidden; }`;
document.head.append(style);
for (const node of page.body.childNodes) if (node.nodeName !== "SCRIPT") document.body.append(document.importNode(node, true));
await new Promise((resolve) => {
  const script = document.createElement("script");
  script.src = "../shared/advice.js";
  script.onload = resolve;
  document.head.append(script);
});
await import(new URL("popup.js", document.baseURI).href);

// Open "See why" so the review shows the signs and their Learn links.
function openWhy() {
  const why = document.querySelector(".why");
  if (why && !why.dataset.opened) { why.dataset.opened = ""; why.open = true; }
}
new MutationObserver(openWhy).observe(document.getElementById("view"), { childList: true, subtree: true });
openWhy();

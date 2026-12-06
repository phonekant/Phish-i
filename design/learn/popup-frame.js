// Shows the real popup (src/popup/popup.html, popup.css and popup.js, unchanged) with the sample
// email, then adds one Learn link to each shown sign. Nothing of the popup is removed or redrawn.
// The fake `chrome` object stands in for the extension APIs that the popup calls.
import { EMAIL_BY_TAB_KEY, GMAIL_ORIGIN } from "../../src/gmail/badge.js";
import { SAMPLE_RESULT, TOPIC_OF, idOfNoticed } from "./sample.js";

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
  /* New in this design: the Learn link under each sign */
  .signal-learn { display: inline-flex; align-items: center; gap: 4px; justify-self: start; min-height: 32px; margin-top: 2px; color: var(--accent); font-size: 13.5px; font-weight: 650; text-decoration: none; }
  .signal-learn:hover { text-decoration: underline; text-underline-offset: 3px; }
  .signal-learn svg { transition: transform .3s var(--ease-out); }
  .signal-learn:hover svg { transform: translateX(3px); }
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

// Add the Learn link to each sign that the popup shows, and open "See why" for the review.
const LEARN = "../../design/learn/learn.html#";
function addLinks() {
  for (const li of document.querySelectorAll(".list li.signal:not([data-learn])")) {
    li.dataset.learn = "";
    const id = idOfNoticed(li.querySelector(".signal-noticed")?.textContent ?? "", globalThis.PhishiAdvice);
    if (!TOPIC_OF[id]) continue;
    const [topic, label] = TOPIC_OF[id];
    const link = document.createElement("a");
    link.className = "signal-learn";
    link.href = LEARN + topic;
    link.target = "_blank";
    link.innerHTML = `<span></span><svg width="16" height="16"><use href="#i-arrow"/></svg>`;
    link.querySelector("span").textContent = label;
    li.querySelector(":scope > span").append(link);
  }
  const why = document.querySelector(".why");
  if (why && !why.dataset.opened) { why.dataset.opened = ""; why.open = true; }
}
new MutationObserver(addLinks).observe(document.getElementById("view"), { childList: true, subtree: true });
addLinks();

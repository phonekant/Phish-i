// Shows the real block page (src/block/block.html, block.css and block.js, unchanged) with one
// sample result from the website check. The fake `chrome` object stands in for the extension APIs.
const TAB_ID = 1;
const CASES = {
  typo: { hostname: "paypa1.com", riskScore: 87, impersonatedDomains: ["paypal.com"], detectedIssues: ["Typosquatting: High domain-string similarity"] },
  level: { hostname: "paypal.com.account-check.xyz", riskScore: 80, impersonatedDomains: ["paypal.com"], detectedIssues: ["Levelsquatting: Trusted domain or website/brand embedded in subdomain"] },
  combo: { hostname: "paypal-billing.com", riskScore: 75, impersonatedDomains: ["paypal.com"], detectedIssues: ["Combosquatting: Website/brand name combined with extra domain terms"] },
  known: { hostname: "att-rsshelp.com", riskScore: 100, impersonatedDomains: ["att.com"], detectedIssues: ["Known phishing domain"] },
};
const sample = CASES[new URL(location.href).searchParams.get("case")] ?? CASES.typo;
const url = `https://${sample.hostname}/login`;
// block.js reads the blocked address from ?url= on its own page.
history.replaceState(null, "", `${location.pathname}?url=${encodeURIComponent(url)}`);

const session = { [`tab_${TAB_ID}`]: { ...sample, url, tabId: TAB_ID, status: "complete" } };
globalThis.chrome = {
  storage: { session: { get: async (key) => (key in session ? { [key]: session[key] } : {}), set: async () => {} } },
  tabs: { getCurrent: async () => ({ id: TAB_ID }), update: async () => {} },
  runtime: { getURL: (path) => path },
};

// The buttons that leave the page do nothing here, so the preview never opens a sample address.
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-go], [data-real-link]")) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

// Load block.html as it is: its styles and its markup, then its script.
const page = new DOMParser().parseFromString(await (await fetch("block.html")).text(), "text/html");
for (const link of page.head.querySelectorAll('link[rel="stylesheet"]')) document.head.append(link.cloneNode());
for (const node of page.body.childNodes) if (node.nodeName !== "SCRIPT") document.body.append(document.importNode(node, true));
await import(new URL("block.js", document.baseURI).href);

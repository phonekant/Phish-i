// Live list of phishing websites from Phishing Army (https://phishing.army/). It collects reports from
// PhishTank, OpenPhish, CERT.PL and others. Most phishing pages today are on free hosting
// (pages.dev, vercel.app, blogspot.com) with names that do not look like a brand, so the lookalike
// check does not find them. On 285 live OpenPhish hosts, the lookalike check blocked 14; this list has 266.
// The list says: "Free for personal and individual use." Each user's browser downloads it for that user.

import { getTrustedDomains } from "../../domains/backend/trustedDomains.js";

export const LIST_URL = "https://phishing.army/download/phishing_army_blocklist_extended.txt";
const CACHE_KEY = "phishiPhishingList";
// The list says that it expires after 4 hours.
const MAX_AGE = 4 * 60 * 60 * 1000;
// 18 hosts of the Tranco top 100,000 are on the list, for example dub.sh and genspark.ai. These are
// real services that some scammers also use. The list does not block them.
const SAFE_TOP = 100000;

let hosts = null;
let loadedAt = 0;
let safe = null;

function parse(text) {
  return new Set(text.split("\n").map((line) => line.trim().toLowerCase()).filter((line) => line && !line.startsWith("#")));
}

async function download() {
  const response = await fetch(LIST_URL);
  if (!response.ok) throw new Error(`Phishing list download failed: ${response.status}`);
  return response.text();
}

async function getHosts() {
  if (hosts && Date.now() - loadedAt < MAX_AGE) return hosts;
  const { [CACHE_KEY]: cached } = await chrome.storage.local.get(CACHE_KEY);
  if (cached && Date.now() - cached.at < MAX_AGE) {
    [hosts, loadedAt] = [parse(cached.text), cached.at];
    return hosts;
  }
  try {
    const text = await download();
    [hosts, loadedAt] = [parse(text), Date.now()];
    await chrome.storage.local.set({ [CACHE_KEY]: { at: loadedAt, text } }).catch(() => {});
  } catch (error) {
    // Offline or the site is down: use the old list if there is one, and try again in 10 minutes.
    console.warn("Unable to download the phishing list.", error);
    hosts = cached ? parse(cached.text) : (hosts ?? new Set());
    loadedAt = Date.now() - MAX_AGE + 10 * 60 * 1000;
  }
  return hosts;
}

export async function isListedPhishing(hostname) {
  const list = await getHosts();
  if (!list.has(hostname) && !list.has(hostname.replace(/^www\./, ""))) return false;
  safe ??= new Set((await getTrustedDomains()).domains.slice(0, SAFE_TOP));
  return !safe.has(hostname);
}

// The same result as Caroline's detector gives for its own known-phishing list
// (domains/backend/detector.js). The list does not say which website the page copies.
export function listedResult(hostname) {
  return {
    hostname,
    verdict: "known-phishing",
    riskScore: 100,
    riskLevel: "very-high",
    homographsquattingMatches: [],
    homographsquattingVisualLookalikeMatches: [],
    typosquattingMatches: [],
    combosquattingMatches: [],
    levelsquattingMatches: [],
    knownPhishingMatches: [{ phishingDomain: hostname, legitimateDomain: "" }],
    impersonatedDomains: [],
    detectedIssues: ["Known phishing domain"],
    explanation: "This hostname is on the Phishing Army list of reported phishing websites.",
  };
}

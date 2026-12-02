// Data layer for the Phish-i popup: every call to the background modules lives here, so a later
// redesign only has to touch rendering (popup.js). No rendering in this file.
//
// Message APIs used (unchanged from each module):
//   Caroline  GET_ACTIVE_TAB_RESULT                        -> { success, tabId, result | null }
//   David     GET_TAB_TRACKERS / TOGGLE_BLOCKING / TOGGLE_SITE_PAUSE, broadcast TRACKERS_UPDATED
//   Eddy      phishi:status / phishi:signIn / phishi:signOut -> { ok, data | error }
//             chrome.storage.session "phishiRecent"        -> recent email results

const TIMEOUT_MS = 5000;
const RECENT_KEY = "phishiRecent";

function send(message, timeoutMs = TIMEOUT_MS) {
  return Promise.race([
    chrome.runtime.sendMessage(message),
    new Promise((_, reject) => setTimeout(() => reject(new Error("No response from the background worker.")), timeoutMs)),
  ]);
}

export async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

// ---- Website impersonation check (Caroline) ----
export async function getSiteResult() {
  const res = await send({ type: "GET_ACTIVE_TAB_RESULT" });
  if (!res?.success) throw new Error(res?.error || "Unable to retrieve detection results.");
  return res.result; // null | { status: "analyzing" | "complete" | "error", hostname, ... }
}

// ---- Trackers (David) ----
export function getTrackers(tabId) {
  return send({ type: "GET_TAB_TRACKERS", tabId });
}
export function setBlockingEnabled(enabled) {
  return send({ type: "TOGGLE_BLOCKING", enabled });
}
export function setSitePaused(hostname, paused) {
  return send({ type: "TOGGLE_SITE_PAUSE", hostname, paused });
}
export function onTrackersUpdated(callback) {
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "TRACKERS_UPDATED") callback(msg.tabId);
    return false;
  });
}

// ---- Gmail (Eddy) ----
export async function gmailStatus() {
  const res = await send({ type: "phishi:status" });
  return !!res?.data?.signedIn;
}
// Sign-in opens Google's consent screen, so it gets no timeout.
export async function gmailSignIn() {
  return chrome.runtime.sendMessage({ type: "phishi:signIn" });
}
export async function gmailSignOut() {
  return send({ type: "phishi:signOut" });
}
export async function getRecentEmails() {
  const stored = await chrome.storage.session.get(RECENT_KEY);
  return stored[RECENT_KEY] ?? [];
}
export function onRecentEmailsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[RECENT_KEY]) callback(changes[RECENT_KEY].newValue ?? []);
  });
}

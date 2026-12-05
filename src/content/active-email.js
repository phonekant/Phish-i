// Which Gmail message is open, and what Phish-i knows about it. Pure logic, no DOM and no chrome.*
// APIs, so it runs as a content script (loaded before gmail-content.js) and in Node tests.
//
// gmail-content.js feeds it the page's hash and the ids of the visible message elements; it
// decides which email is active, asks for a scan through an injected scan() function, and reports
// state changes through an injected report() function.

(function (root) {
  "use strict";

  // ---------------- Routes ----------------
  // A conversation's hash ends in a thread token:
  //   #inbox/FMfcgzQXJWDsKmVhtRxDqBzzNlbzVwWn, #label/Work/FMfcgz…, #search/invoice/FMfcgz…,
  //   #sent/18c2f0a1b2c3d4e5 (older 16-hex-digit ids)
  // List views don't: #inbox, #inbox/p2, #category/promotions, #label/Work, #search/invoice.
  const THREAD_TOKEN = /^[A-Za-z0-9_-]{24,}$/;
  const LEGACY_THREAD_ID = /^[0-9a-f]{16}$/i;

  /** The route's path: the hash without "#" and without Gmail's "?compose=…" style query. */
  function routeKey(hash) {
    return String(hash || "").replace(/^#/, "").split("?")[0];
  }

  function routeOf(hash) {
    const parts = routeKey(hash).split("/").filter(Boolean);
    const last = parts[parts.length - 1] || "";
    const conversation = parts.length >= 2 && (THREAD_TOKEN.test(last) || LEGACY_THREAD_ID.test(last));
    return { key: parts.join("/"), conversation, thread: conversation ? last : null };
  }

  // ---------------- States ----------------
  // none       no email open (a list view, or not Gmail)
  // pending    an email is open and being checked, or the conversation is still being drawn
  // result     checked by the model
  // unavailable the model didn't run; the result is rules-only
  // signedOut  Gmail isn't connected
  // off        protection or the email check is off
  // error      the analysis failed
  // Returns null for a scan that the worker dropped because the settings changed while it ran
  // (the caller then checks the email again).
  function stateFromResponse(messageId, res) {
    if (!res || !res.ok) return { state: res && res.notSignedIn ? "signedOut" : "error", messageId };
    const data = res.data || {};
    if (data.off) return { state: "off", messageId };
    if (data.stale) return null; // settings changed during the scan; a re-check is on its way
    if (!data.risk) return { state: "error", messageId };
    return {
      state: data.risk.source === "model" ? "result" : "unavailable",
      messageId,
      risk: data.risk,
      epoch: data.epoch,
      // Signal ids and titles only (for the banner); the model's own entry is the score itself.
      signals: (data.reasons || []).filter((r) => r.category !== "model").map((r) => ({ id: r.id, title: r.title })),
    };
  }

  // ---------------- The banner ----------------
  // The "Possible phishing" banner shows only when all of these hold:
  //   - the open email was checked by the model (state "result") and scored 65 or more ("danger");
  //     a rules-only result never shows it;
  //   - the worker stored that same state for this tab (confirmed), so the banner agrees with the
  //     popup and the badge, and a report the worker dropped shows nothing;
  //   - the user hasn't dismissed it for this message in this page session.
  const DANGER_FROM = 65;
  function bannerFor({ current, confirmed, dismissed }) {
    if (!current || current.state !== "result" || !current.messageId) return null;
    if (current.risk?.source !== "model" || !(current.risk.score >= DANGER_FROM)) return null;
    if (!confirmed || confirmed.state !== "result" || confirmed.messageId !== current.messageId) return null;
    if (dismissed && dismissed.has(current.messageId)) return null;
    return { messageId: current.messageId, score: current.risk.score, signals: current.signals || [] };
  }

  // ---------------- The active email ----------------
  class ActiveEmail {
    /**
     * @param {{ scan: (messageId: string) => Promise<any>, report: (state: object) => void }} io
     *   scan: asks the worker to analyze one message; resolves to its { ok, data } response.
     *   report: receives each new state (only when it changes).
     */
    constructor({ scan, report }) {
      this.scan = scan;
      this.report = report;
      this.routeKey = null;
      this.prevVisible = new Set(); // message ids visible at the previous check
      this.stale = new Map();       // id -> route it belonged to, for ids on screen when the route changed
      this.activeId = null;
      this.token = 0;               // bumped whenever a scan starts or the active email changes
      this.current = null;          // last reported { state, messageId, ... }
      this.scans = 0;               // number of scans started (for tests and logging)
    }

    /**
     * Call on every DOM change and URL change.
     * @param {{ hash: string, visibleIds: string[] }} snapshot visibleIds in page order, newest last
     */
    update({ hash, visibleIds }) {
      const route = routeOf(hash);
      const visible = new Set(visibleIds);

      // Gmail changes the URL before it swaps the page, so the previous email can still be on
      // screen right after a navigation. Whatever was visible at the previous check stays out of
      // the running until it has left the screen. A message first seen now is not affected.
      // Going back to the conversation it belongs to (e.g. inbox and straight back, before Gmail
      // redrew anything) makes it eligible again.
      if (route.key !== this.routeKey) {
        for (const id of this.prevVisible) if (!this.stale.has(id)) this.stale.set(id, this.routeKey);
        this.routeKey = route.key;
      }
      for (const id of this.stale.keys()) if (!visible.has(id)) this.stale.delete(id);
      this.prevVisible = visible;
      const isStale = (id) => this.stale.has(id) && this.stale.get(id) !== route.key;

      if (!route.conversation) return this.setActive(null, "none");

      // In a conversation, the newest visible message is the one being read.
      let next = null;
      for (let i = visibleIds.length - 1; i >= 0; i--) {
        if (!isStale(visibleIds[i])) { next = visibleIds[i]; break; }
      }
      if (next === null) return this.setActive(null, "pending"); // still drawing: clear the old score now
      if (next !== this.activeId) return this.setActive(next, "pending");
      // Same message re-rendered: nothing to do.
    }

    /** Settings or sign-in changed: check the open email again, ignoring any scan in flight. */
    recheck() {
      if (this.activeId) this.startScan(this.activeId);
    }

    setActive(id, state) {
      const changed = id !== this.activeId || (id === null && this.current?.state !== state);
      if (!changed) return;
      this.activeId = id;
      this.token++; // any scan still running is now for an email that isn't open
      if (id) this.startScan(id);
      else this.set({ state, messageId: null });
    }

    async startScan(id, retries = 3) {
      const token = ++this.token;
      this.scans++;
      this.set({ state: "pending", messageId: id }, true);
      let res;
      try {
        res = await this.scan(id);
      } catch (error) {
        res = { ok: false, error: String(error && error.message || error) };
      }
      // Apply only if this is still the newest scan of the email that is still open.
      if (token !== this.token || id !== this.activeId) return;
      const next = stateFromResponse(id, res);
      if (next) this.set(next);
      else if (retries > 0) this.startScan(id, retries - 1); // settings changed while it ran: check again
    }

    set(next, force = false) {
      const same = this.current && this.current.state === next.state && this.current.messageId === next.messageId;
      this.current = next;
      if (!same || force) this.report(next);
    }
  }

  const api = { routeOf, routeKey, stateFromResponse, bannerFor, DANGER_FROM, ActiveEmail };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PhishiActiveEmail = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

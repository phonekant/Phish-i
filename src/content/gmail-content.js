// Runs on mail.google.com after active-email.js and banner.js. Finds the message elements on
// screen and tells active-email.js about them; it decides which email is open, asks the worker to
// check it, and the state it reports is sent to the worker (which sets the toolbar badge and
// serves the popup). A model score of 65 or more also shows the "Possible phishing" banner above
// the open message.
//
// Nothing from the email (subject, body, links) is logged here.

(() => {
  const { ActiveEmail, bannerFor } = globalThis.PhishiActiveEmail;
  const { Banner } = globalThis.PhishiBanner;

  // Gmail tags each rendered message with its API message ID (hex) in data-legacy-message-id.
  // Fallback: data-message-id="#msg-f:<decimal>" -> same ID in hex.
  // Only message elements carry these attributes; inbox rows carry thread attributes instead.
  function messageIdOf(el) {
    const legacy = el.getAttribute("data-legacy-message-id");
    if (legacy) return legacy;
    const m = el.getAttribute("data-message-id")?.match(/msg-f:(\d+)/);
    return m ? BigInt(m[1]).toString(16) : null;
  }

  // Gmail keeps earlier views in the page, hidden, so only messages on screen count.
  const isVisible = (el) => (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

  let elements = new Map(); // message id -> its element on screen (from the last check)
  function visibleIds() {
    elements = new Map();
    for (const el of document.querySelectorAll("[data-legacy-message-id], [data-message-id]")) {
      const id = messageIdOf(el);
      if (id && !elements.has(id) && isVisible(el)) elements.set(id, el);
    }
    return [...elements.keys()]; // page order: the newest message of a conversation is last
  }

  // ---------------- Banner ----------------
  const banner = new Banner({
    cssUrls: [chrome.runtime.getURL("extension/ui/banner/banner.css"), chrome.runtime.getURL("src/content/banner.css")],
  });
  const dismissed = new Set(); // message ids dismissed in this page session
  let confirmed = null; // the state the worker stored for this tab, for the latest report only

  function syncBanner() {
    const show = bannerFor({ current: active.current, confirmed, dismissed });
    const anchor = show && elements.get(show.messageId);
    if (!anchor || !anchor.isConnected) return banner.remove();
    banner.show(anchor, show, (messageId) => dismissed.add(messageId));
  }

  // ---------------- Extension reload ----------------
  // When the extension is reloaded or updated, this script stays in the open Gmail page but loses its
  // connection: chrome.runtime.sendMessage then throws at once ("Extension context invalidated").
  // send() never throws, and the first failure stops this script, so it does not fail again on
  // every Gmail redraw. The new copy of the extension runs again after the page reloads.
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    window.removeEventListener("hashchange", check);
    banner.remove();
  }
  function send(message) {
    if (stopped) return Promise.resolve(null);
    try {
      if (!chrome.runtime?.id) throw new Error("Extension context invalidated.");
      return chrome.runtime.sendMessage(message);
    } catch (error) {
      stop();
      return Promise.reject(error);
    }
  }

  // ---------------- Open email ----------------
  // One id per loaded page, so the worker can tell a reloaded Gmail from late reports.
  const pageId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let seq = 0;

  const active = new ActiveEmail({
    scan: (messageId) => send({ type: "phishi:analyzeEmail", messageId }),
    report: ({ state, messageId, epoch }) => {
      const mine = ++seq;
      confirmed = null; // a new state: nothing is confirmed until the worker stores it
      syncBanner(); // so switching emails, the inbox, sign-out and protection off remove it at once
      send({ type: "phishi:activeEmail", pageId, seq: mine, state, messageId, epoch })
        .then((res) => {
          if (mine !== seq || !res?.ok || !res.data?.applied) return; // a newer report, or dropped
          confirmed = { state: res.data.state, messageId: res.data.messageId };
          syncBanner();
        })
        .catch(() => {}); // the extension was reloaded; this page is no longer connected
    },
  });

  const check = () => {
    active.update({ hash: location.hash, visibleIds: visibleIds() });
    syncBanner(); // Gmail may have redrawn the message: put the banner back above it
  };

  // The URL changes first (check now, so the previous email's score clears at once), then Gmail
  // draws the new view (the observer checks again, at most every 150 ms).
  window.addEventListener("hashchange", check);
  let pending = null;
  const observer = new MutationObserver(() => {
    pending ??= setTimeout(() => { pending = null; if (!stopped) check(); }, 150);
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });

  // Protection, the email switch or sign-in changed: check the open email again. A scan that was
  // already running is ignored, so an old result never comes back.
  const emailOn = (s) => ({ enabled: true, email: true, ...s });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const settings = changes.phishiSettings;
    const relevant = changes.phishiSignedIn || (settings &&
      (emailOn(settings.oldValue).enabled !== emailOn(settings.newValue).enabled || emailOn(settings.oldValue).email !== emailOn(settings.newValue).email));
    if (relevant) active.recheck();
  });

  check();
})();

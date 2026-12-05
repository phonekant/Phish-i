// Runs on mail.google.com after active-email.js. Finds the message elements on screen and tells
// active-email.js about them; it decides which email is open, asks the worker to check it, and the
// state it reports is sent to the worker (which sets the toolbar badge and serves the popup).
//
// Nothing from the email (subject, body, links) is logged here.

(() => {
  const { ActiveEmail } = globalThis.PhishiActiveEmail;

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

  function visibleIds() {
    const ids = [];
    for (const el of document.querySelectorAll("[data-legacy-message-id], [data-message-id]")) {
      const id = messageIdOf(el);
      if (id && !ids.includes(id) && isVisible(el)) ids.push(id);
    }
    return ids; // page order: the newest message of a conversation is last
  }

  // One id per loaded page, so the worker can tell a reloaded Gmail from late reports.
  const pageId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let seq = 0;

  const active = new ActiveEmail({
    scan: (messageId) => chrome.runtime.sendMessage({ type: "phishi:analyzeEmail", messageId }),
    report: ({ state, messageId, epoch }) => {
      chrome.runtime.sendMessage({ type: "phishi:activeEmail", pageId, seq: ++seq, state, messageId, epoch })
        .catch(() => {}); // the extension was reloaded; this page is no longer connected
    },
  });

  const check = () => active.update({ hash: location.hash, visibleIds: visibleIds() });

  // The URL changes first (check now, so the previous email's score clears at once), then Gmail
  // draws the new view (the observer checks again, at most every 150 ms).
  window.addEventListener("hashchange", check);
  let pending = null;
  new MutationObserver(() => {
    pending ??= setTimeout(() => { pending = null; check(); }, 150);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });

  // Protection, the email switch or sign-in changed: check the open email again. A scan that was
  // already running is ignored, so an old result never comes back.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.phishiSettings || changes.phishiSignedIn)) active.recheck();
  });

  check();
})();

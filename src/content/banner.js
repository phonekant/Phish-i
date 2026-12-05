// The "Possible phishing" banner above an open Gmail message. Runs as a content script (before
// gmail-content.js), which decides when to show it (see bannerFor in active-email.js).
//
// Its wording comes from src/shared/advice.js, the same as the popup's "See why".
// It uses Maggie's banner markup and styles (extension/ui/banner/banner.css) inside a shadow root,
// so Gmail's styles can't change it, plus src/content/banner.css to place it above the message.
// Every piece of text goes in with textContent.

(function (root) {
  "use strict";

  // The same advice as the popup (src/shared/advice.js, loaded before this file).
  const Advice = root.PhishiAdvice || (typeof require === "function" ? require("../shared/advice.js") : null);
  const adviceFor = (signals) => Advice.nextStep(signals);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  class Banner {
    constructor({ cssUrls }) {
      this.cssUrls = cssUrls;
      this.host = null;
      this.messageId = null;
    }

    /** Show (or keep) the banner for a message, directly above its element. */
    show(anchor, { messageId, score, signals = [] }, onDismiss) {
      if (!this.host || this.messageId !== messageId) this.build({ messageId, score, signals }, onDismiss);
      if (this.host.nextElementSibling !== anchor) anchor.before(this.host); // Gmail redrew the message
    }

    remove() {
      this.host?.remove();
      this.host = null;
      this.messageId = null;
    }

    build({ messageId, score, signals }, onDismiss) {
      this.remove();
      const host = el("div");
      host.setAttribute("data-phishi-banner", messageId);
      const shadow = host.attachShadow({ mode: "open" });
      for (const href of this.cssUrls) {
        const link = el("link");
        link.rel = "stylesheet";
        link.href = href;
        shadow.append(link);
      }

      const banner = el("div", "severity-high");
      banner.id = "safety-ext-banner";
      banner.setAttribute("role", "alert");
      const content = el("div", "safety-ext-content");
      const header = el("div", "safety-ext-header");
      header.append(el("span", null, "⚠"), el("span", null, "Possible phishing"));
      const reasons = el("ul", "safety-ext-reasons");
      // What Phish-i noticed (up to two signs), kept apart from the model score line above.
      const noticed = signals.slice(0, 2).map((s) => Advice.explain(s).noticed);
      for (const line of noticed.length ? noticed : [Advice.NO_SIGNALS]) reasons.append(el("li", null, line));
      content.append(
        header,
        el("p", "safety-ext-score", `Phish-i's model scored this email ${score} out of 100.`),
        reasons,
        el("div", "safety-ext-advice", adviceFor(signals)),
      );
      const actions = el("div", "safety-ext-actions");
      const dismiss = el("button", "safety-ext-btn-dismiss", "Dismiss");
      dismiss.type = "button";
      dismiss.addEventListener("click", () => { this.remove(); onDismiss(messageId); });
      actions.append(dismiss);
      banner.append(content, actions);
      shadow.append(banner);

      this.host = host;
      this.messageId = messageId;
    }
  }

  const api = { Banner, adviceFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PhishiBanner = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

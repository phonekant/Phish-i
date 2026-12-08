(() => {
  const DISPLAY_MS = 6000;
  let shownURL;
  let pendingURL;
  let retryURL;
  let settingsVersion = 0;
  let dismiss;

  async function showWarning() {
    const url = location.href;
    if (document.hidden || shownURL === url || pendingURL === url) return;
    pendingURL = url;
    const version = settingsVersion;
    try {
      const warning = await chrome.runtime.sendMessage({ type: "phishi:getWebsiteWarning" });
      if (warning?.url !== url) return;
      const { messageCard } = await import(chrome.runtime.getURL("src/popup/message-card.js"));
      if (location.href !== url || document.hidden || shownURL === url || version !== settingsVersion) return;

      // The markup and CSS are bundled with the extension. The detector result goes through textContent.
      const templates = document.createElement("template");
      templates.innerHTML = warning.html;
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "closed" });
      const styles = new CSSStyleSheet();
      styles.replaceSync(warning.css.replaceAll(":root", ":host") + `
        :host {
          position: fixed;
          z-index: 2147483647;
          inset: 16px 16px auto auto;
          width: min(360px, calc(100vw - 32px));
          max-height: calc(100dvh - 32px);
          overflow: auto;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          box-shadow: 0 10px 36px #0005;
          font-family: var(--font);
        }
        .popup { width: 100%; }
        .top { padding-block: 6px; }
        .icon-btn { font-size: 24px; }
        .icon-btn:hover { background: var(--raised); }
      `);
      shadow.adoptedStyleSheets = [styles];

      const panel = document.createElement("div");
      panel.className = "popup";
      const header = document.createElement("div");
      header.className = "top";
      const title = document.createElement("span");
      title.className = "wordmark";
      title.textContent = "Phish-i";
      const close = document.createElement("button");
      close.className = "icon-btn";
      close.type = "button";
      close.setAttribute("aria-label", "Dismiss website warning");
      close.textContent = "×";
      header.append(title, close);
      const card = messageCard(warning.message, templates.content);
      card.setAttribute("role", "alert");
      panel.append(header, card);
      shadow.append(panel);

      dismiss?.();
      shownURL = url;
      document.documentElement.append(host);
      const remove = () => {
        clearTimeout(timer);
        host.remove();
        dismiss = undefined;
      };
      const timer = setTimeout(remove, DISPLAY_MS);
      dismiss = remove;
      close.addEventListener("click", remove);
    } catch {
      // An extension reload or page navigation can interrupt a pending warning.
    } finally {
      if (pendingURL === url) {
        pendingURL = undefined;
        if (retryURL === url) {
          retryURL = undefined;
          showWarning();
        }
      }
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "phishi:websiteWarningReady" || message.url !== location.href) return;
    if (pendingURL === message.url) retryURL = message.url;
    else showWarning();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const settings = changes.phishiSettings?.newValue;
    if (area === "local" && (settings?.enabled === false || settings?.website === false)) {
      settingsVersion++;
      dismiss?.();
    }
  });
  document.addEventListener("visibilitychange", showWarning);
  window.navigation?.addEventListener("currententrychange", () => {
    if (location.href !== shownURL) dismiss?.();
  });
  addEventListener("pagehide", () => dismiss?.());
  showWarning();
})();

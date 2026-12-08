// Phish-i service-worker entry. Chrome loads this file (see manifest.json "background").
//
// MV3 service workers allow static imports only. Each feature module registers its listeners
// synchronously while it is imported or initialized, so wake-up events are always delivered.
//
// - Gmail (Eddy): exposes init(); called below inside try/catch.
// - Website impersonation check (Caroline) and tracker protection (David): imported for their
//   top-level listener registration. try/catch cannot wrap a static import, so
//   scripts/smoke-sw.mjs checks that all three load and register.
import { init as initGmail } from "./gmail/module.js";
import "../domains/background.js";
import "../trackers/background.js";
import { initWebsiteGuard } from "./block/guard.js";
import { refreshBadge } from "./gmail/badge.js";
import { initWebsiteWarning, notifyWebsiteWarning } from "./block/website-warning.js";

try {
  initGmail();
} catch (error) {
  console.error("[Phish-i] Gmail module failed to start:", error);
}

initWebsiteWarning();
initWebsiteGuard({
  onWebsiteOpen: (result) => {
    refreshBadge(result.tabId);
    notifyWebsiteWarning(result);
  },
});

// Phish-i service-worker entry. Chrome loads this file (see manifest.json "background").
//
// MV3 service workers only allow static imports. Each feature module registers its listeners
// synchronously while it is imported or initialized, so wake-up events are always delivered.
//
// - Gmail (Eddy): exposes init(); called below inside try/catch.
// - Website impersonation check (Caroline) and tracker protection (David): imported unchanged.
//   Their files register listeners at their top level, so importing them is enough. try/catch
//   cannot wrap a static import; scripts/smoke-sw.mjs checks that all three load and register.
import { init as initGmail } from "./gmail/module.js";
import "../domains/background.js";
import "../trackers/background.js";

try {
  initGmail();
} catch (error) {
  console.error("[Phish-i] Gmail module failed to start:", error);
}

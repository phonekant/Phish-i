// Shared integration flags for the combined Phish-i extension.

// Caroline's website impersonation check (domains/background.js, domains/backend/detector.js).
// While false, the worker makes no website lookups (no Tranco download) and the popup shows
// "Fake website check" as "Coming soon". tests/config.test.mjs and scripts/package_extension.py
// expect exactly this line, so change them with it.
export const DOMAIN_DETECTION_READY = true;

// The block page for fake websites (src/block). While false, Phish-i checks websites and shows the
// result in the popup, but it does not stop the page. Set it to true when the website check blocks
// few enough real websites.
export const WEBSITE_BLOCK_READY = false;

// DEV ONLY. Set to a number from 1 to 100 to force every email's score (shown as a model score),
// e.g. to demonstrate the 29 / 30 / 64 / 65 level boundaries, then reload the extension.
// MUST be null when committed or packaged: tests/config.test.mjs and scripts/package_extension.py
// both refuse anything else.
export const DEV_SCORE_OVERRIDE = null;

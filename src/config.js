// Shared integration flags for the combined Phish-i extension.

// Caroline's detectSpoofing() (domains/backend/detector.js) is still a placeholder that returns
// "high risk" for every site. While this is false, the popup keeps "Fake website check" as
// "Coming soon" and never shows the placeholder's result.
// Caroline: set this to true when the real detection algorithm lands.
export const DOMAIN_DETECTION_READY = false;

// DEV ONLY. Set to a number from 1 to 100 to force every email's score (shown as a model score),
// e.g. to demonstrate the 29 / 30 / 64 / 65 level boundaries, then reload the extension.
// MUST be null when committed or packaged: tests/config.test.mjs and scripts/package_extension.py
// both refuse anything else.
export const DEV_SCORE_OVERRIDE = null;

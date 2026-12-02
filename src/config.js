// Shared integration flags for the combined Phish-i extension.

// Caroline's detectSpoofing() (domains/backend/detector.js) is still a placeholder that returns
// "high risk" for every site. While this is false, the domain module still runs, but the UI shows
// "Website impersonation check: not active yet" and never displays its score or risk level.
// Caroline: set this to true when the real detection algorithm lands.
export const DOMAIN_DETECTION_READY = false;

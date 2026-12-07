
/*
 * background.js
 * Chrome Extension Manifest V3 Service Worker
 *
 * Responsibilities:
 * 1. Monitor website navigation.
 * 2. Extract the hostname.
 * 3. Run the domain-spoofing detection algorithm.
 * 4. Save detection results in chrome.storage.session.
 * 5. Provide results to the frontend through Chrome messaging.
 */

// Import the main domain-spoofing detection algorithm
import { detectSpoofing } from "./backend/detector.js";
// Phish-i: the website check stays off until src/config.js says it is ready.
import { DOMAIN_DETECTION_READY } from "../src/config.js";


// 1. CONFIGURATION
// This defines helper functions for URLs and storage keys.

// Storage key for each browser tab
function getStorageKey(tabId) {
    return `tab_${tabId}`;
}


// Check whether a URL is an HTTP or HTTPS website
function isSupportedURL(url) {
    try {
        const parsedURL = new URL(url);

        return (
            parsedURL.protocol === "http:" ||
            parsedURL.protocol === "https:"
        );
    } catch {
        return false;
    }
}


// Extract the hostname from a URL
function extractHostname(url) {
    return new URL(url).hostname;
}


// 2. MONITOR WEBSITE NAVIGATION
// This detects when a user visits a new website.

chrome.webNavigation.onCommitted.addListener(async (details) => {

    // Phish-i: do nothing while the website check is "Coming soon" (no lookup, no Tranco request,
    // nothing stored), or while protection or "Fake website check" is off (set in the popup).
    if (!DOMAIN_DETECTION_READY) {
        return;
    }
    const { phishiSettings: settings = {} } = await chrome.storage.local.get("phishiSettings");
    if (settings.enabled === false || settings.website === false) {
        return;
    }

    // Only analyze main-frame navigation, not embedded frames
    if (details.frameId !== 0) {
        return;
    }

    const tabId = details.tabId;
    const url = details.url;

    // Ignore invalid tab IDs and unsupported URLs
    if (tabId < 0 || !isSupportedURL(url)) {
        return;
    }

    // Extract the website's hostname
    const hostname = extractHostname(url);

    // Generate an ID to distinguish overlapping analyses
    const requestId = crypto.randomUUID();

    const storageKey = getStorageKey(tabId);

    // Phish-i: the tab may have closed while the settings were read. Don't store anything for it.
    if (closedTabs.has(tabId)) {
        return;
    }

    console.log("Analyzing website:", hostname);


    // 3. SAVE INITIAL ANALYSIS STATUS
    // This saves an analyzing status so the frontend knows that detection is currently in progress.

    await chrome.storage.session.set({
        [storageKey]: {
            status: "analyzing",
            tabId: tabId,
            url: url,
            hostname: hostname,
            requestId: requestId,
            updatedAt: Date.now()
        }
    });


    // 4. RUN THE DETECTION ALGORITHM
    // This calls the backend algorithm.

    try {

        // Call the main backend detection function
        const detectionResult = await detectSpoofing(hostname);

        // Check that this is still the latest analysis
        const stored = await chrome.storage.session.get(storageKey);

        if (stored[storageKey]?.requestId !== requestId) {
            return;
        }

        // Phish-i: the tab closed while this ran (its record may have been removed after the read above).
        if (closedTabs.has(tabId)) {
            return;
        }

        // Combine the algorithm's results with website information
        const finalResult = {
            ...detectionResult,

            tabId: tabId,
            url: url,
            hostname: hostname,

            status: "complete",
            checkedAt: Date.now()
        };


        // 5. SAVE DETECTION RESULTS
        // This saves the completed detection results.

        await chrome.storage.session.set({
            [storageKey]: finalResult
        });

        console.log("Detection completed:", finalResult);

    } catch (error) {

        console.error("Domain detection failed:", error);

        // Check that this is still the latest analysis
        const stored = await chrome.storage.session.get(storageKey);

        if (stored[storageKey]?.requestId !== requestId) {
            return;
        }

        // Phish-i: the tab closed while this ran (its record may have been removed after the read above).
        if (closedTabs.has(tabId)) {
            return;
        }

        // Save the error status
        await chrome.storage.session.set({
            [storageKey]: {
                status: "error",
                tabId: tabId,
                url: url,
                hostname: hostname,
                error: "Unable to analyze this domain.",
                updatedAt: Date.now()
            }
        });
    }
});


// 6. HANDLE FRONTEND REQUESTS
// This allows the frontend to retrieve results.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

    // Handle requests from the extension popup
    if (message.type === "GET_ACTIVE_TAB_RESULT") {

        (async () => {

            try {

                // Find the currently active browser tab
                const [activeTab] = await chrome.tabs.query({
                    active: true,
                    lastFocusedWindow: true
                });

                if (typeof activeTab?.id !== "number") {
                    sendResponse({
                        success: false,
                        error: "No active tab found."
                    });
                    return;
                }

                const storageKey = getStorageKey(activeTab.id);

                // Retrieve the saved detection results
                const stored = await chrome.storage.session.get(storageKey);

                sendResponse({
                    success: true,
                    tabId: activeTab.id,
                    result: stored[storageKey] || null
                });

            } catch (error) {

                console.error("Unable to retrieve detection results:", error);

                sendResponse({
                    success: false,
                    error: "Unable to retrieve detection results."
                });
            }

        })();

        // Keep the message channel open for the asynchronous response
        return true;
    }
});


// 7. CLEAN UP WHEN A TAB IS CLOSED
// This deletes stored results when a tab closes.

// Phish-i: tabs closed since the worker started, so late work can't store results for them.
const closedTabs = new Set();

chrome.tabs.onRemoved.addListener(async (tabId) => {

    closedTabs.add(tabId);

    const storageKey = getStorageKey(tabId);

    // Remove the tab's saved detection results
    await chrome.storage.session.remove(storageKey);

    console.log("Removed stored results for tab:", tabId);
});


/*
 * Retrieves the latest Tranco domain list, including subdomains.
 * Downloads and parses the list.
 * Caches the results using chrome.storage.local.
 */

const TRANCO_API_URL =
    "https://tranco-list.eu/api/lists/date/latest?subdomains=true";

const CACHE_KEY = "trancoTrustedDomains";

// Refresh the list every 24 hours
const CACHE_DURATION = 24 * 60 * 60 * 1000;


/*
 * Retrieve the latest Tranco list metadata
 */

async function getTrancoListMetadata() {

    const response = await fetch(TRANCO_API_URL);

    if (!response.ok) {
        throw new Error(
            `Tranco API request failed: ${response.status}`
        );
    }

    const metadata = await response.json();

    if (metadata.failed) {
        throw new Error("Tranco list generation failed.");
    }

    if (!metadata.available) {
        throw new Error(
            "The latest Tranco list is not available yet."
        );
    }

    if (!metadata.download) {
        throw new Error(
            "Tranco API did not provide a download URL."
        );
    }

    return metadata;
}


/*
 * Download the actual Tranco domain list
 */

async function downloadTrancoList(downloadURL) {

    const response = await fetch(downloadURL);

    if (!response.ok) {
        throw new Error(
            `Tranco download failed: ${response.status}`
        );
    }

    return await response.text();
}


/*
 * Extract domains from the downloaded list
 *
 * Tranco's standard list format:
 *
 * 1,google.com
 * 2,youtube.com
 * 3,facebook.com
 */

function parseTrancoList(listContents) {

    const lines = listContents.split(/\r?\n/);

    const domains = [];

    for (const line of lines) {

        if (!line.trim()) {
            continue;
        }

        const columns = line.split(",");

        // The domain is the second column
        if (columns.length < 2) {
            continue;
        }

        const domain = columns[1].trim().toLowerCase();

        if (domain) {
            domains.push(domain);
        }
    }

    return domains;
}


/*
 * Retrieve cached domains if available
 */

async function getCachedDomains() {

    const stored = await chrome.storage.local.get(CACHE_KEY);

    const cachedData = stored[CACHE_KEY];

    if (!cachedData) {
        return null;
    }

    const cacheIsValid =
        Date.now() - cachedData.timestamp < CACHE_DURATION;

    if (!cacheIsValid) {
        return null;
    }

    return cachedData.domains;
}


/*
 * Save domains to local storage
 */

async function cacheDomains(domains, listId) {

    await chrome.storage.local.set({

        [CACHE_KEY]: {
            domains: domains,
            listId: listId,
            timestamp: Date.now()
        }

    });
}


/*
 * Main function: Get the trusted domains
 */

export async function getTrustedDomains() {

    // First, check whether a valid cached list exists
    const cachedDomains = await getCachedDomains();

    if (cachedDomains) {
        console.log("Using cached Tranco domain list.");

        return cachedDomains;
    }

    console.log("Downloading latest Tranco domain list.");

    // Retrieve list metadata
    const metadata = await getTrancoListMetadata();

    // Download the actual list
    const listContents = await downloadTrancoList(
        metadata.download
    );

    // Extract the domains
    const domains = parseTrancoList(listContents);

    if (domains.length === 0) {
        throw new Error("The downloaded Tranco list is empty.");
    }

    // Save the domains for future use
    await cacheDomains(domains, metadata.list_id);

    console.log(
        `Downloaded ${domains.length} trusted domains from Tranco.`
    );

    return domains;
}
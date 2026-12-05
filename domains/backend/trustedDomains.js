/*
 * Retrieves the latest Tranco list with subdomains and caches it in IndexedDB.
 * IndexedDB is used instead of chrome.storage.local because a large domain
 * list can exceed chrome.storage.local's quota.
 */

const TRANCO_API_URL =
    "https://tranco-list.eu/api/lists/date/latest?subdomains=true";
const DATABASE_NAME = "phish-i-domain-data";
const DATABASE_VERSION = 1;
const STORE_NAME = "lists";
const CACHE_KEY = "latest";
const CACHE_DURATION = 24 * 60 * 60 * 1000;

let memoryCache = null;
let pendingLoad = null;

function openDatabase() {
    return new Promise((resolve, reject) => {
        if (!globalThis.indexedDB) {
            reject(new Error("IndexedDB is unavailable in this extension context."));
            return;
        }

        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: "key" });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Unable to open IndexedDB."));
    });
}

async function readCachedList() {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, "readonly");
        const request = transaction.objectStore(STORE_NAME).get(CACHE_KEY);

        request.onsuccess = () => {
            const value = request.result;
            if (!value || !Array.isArray(value.domains)) {
                resolve(null);
                return;
            }

            const isFresh = Date.now() - value.timestamp < CACHE_DURATION;
            resolve(isFresh ? value : null);
        };

        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => {
            db.close();
            reject(transaction.error);
        };
    });
}

async function writeCachedList(value) {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put({
            key: CACHE_KEY,
            ...value
        });

        transaction.oncomplete = () => {
            db.close();
            resolve();
        };
        transaction.onerror = () => {
            db.close();
            reject(transaction.error || new Error("Unable to cache Tranco list."));
        };
        transaction.onabort = () => {
            db.close();
            reject(transaction.error || new Error("Tranco cache transaction aborted."));
        };
    });
}

async function getTrancoListMetadata() {
    const response = await fetch(TRANCO_API_URL);

    if (!response.ok) {
        throw new Error(`Tranco API request failed: ${response.status}`);
    }

    const metadata = await response.json();

    if (metadata.failed) throw new Error("Tranco list generation failed.");
    if (!metadata.available) throw new Error("The latest Tranco list is not available yet.");
    if (!metadata.download) throw new Error("Tranco API did not provide a download URL.");

    return metadata;
}

async function downloadTrancoList(downloadURL) {
    const response = await fetch(downloadURL);

    if (!response.ok) {
        throw new Error(`Tranco download failed: ${response.status}`);
    }

    return response.text();
}

export function parseTrancoList(listContents) {
    if (typeof listContents !== "string") {
        throw new TypeError("Tranco list contents must be text.");
    }

    const domains = [];
    const seen = new Set();

    for (const line of listContents.split(/\r?\n/)) {
        if (!line.trim()) continue;

        const comma = line.indexOf(",");
        if (comma < 0) continue;

        const domain = line.slice(comma + 1).trim().toLowerCase().replace(/\.$/, "");
        if (!domain || seen.has(domain)) continue;

        seen.add(domain);
        domains.push(domain);
    }

    return domains;
}

export async function getTrustedDomains({ forceRefresh = false } = {}) {
    if (!forceRefresh && memoryCache &&
        Date.now() - memoryCache.timestamp < CACHE_DURATION) {
        return memoryCache;
    }

    if (!forceRefresh && pendingLoad) return pendingLoad;

    pendingLoad = (async () => {
        if (!forceRefresh) {
            try {
                const cached = await readCachedList();
                if (cached) {
                    memoryCache = cached;
                    console.info("Using cached Tranco list:", cached.listId);
                    return cached;
                }
            } catch (error) {
                console.warn("Unable to read cached Tranco list; will fetch it.", error);
            }
        }

        console.info("Downloading latest Tranco list with subdomains.");
        const metadata = await getTrancoListMetadata();
        const contents = await downloadTrancoList(metadata.download);
        const domains = parseTrancoList(contents);

        if (domains.length === 0) {
            throw new Error("The downloaded Tranco list is empty or invalid.");
        }

        const result = {
            domains,
            listId: metadata.list_id || metadata.listId || null,
            timestamp: Date.now()
        };

        // If IndexedDB caching fails, keep this worker's in-memory copy usable.
        memoryCache = result;
        try {
            await writeCachedList(result);
        } catch (error) {
            console.warn("Unable to persist Tranco list in IndexedDB.", error);
        }

        console.info(`Loaded ${domains.length} Tranco domains.`);
        return result;
    })();

    try {
        return await pendingLoad;
    } finally {
        pendingLoad = null;
    }
}
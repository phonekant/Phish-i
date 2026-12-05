import { getTrustedDomains } from "./trustedDomains.js";
import { buildSkeletonIndex } from "./homographsquatting.js";

let cachedIndexPromise = null;
let cachedListId = null;

/*
 * Build once per service-worker lifetime. trustedDomains.js separately caches
 * the downloaded list in IndexedDB, so a new worker does not redownload it.
 */
export async function generateSkeletonMap({ forceRefresh = false } = {}) {
    if (cachedIndexPromise && !forceRefresh) return cachedIndexPromise;

    cachedIndexPromise = (async () => {
        const { domains, listId } = await getTrustedDomains();
        const index = buildSkeletonIndex(domains);
        cachedListId = listId || null;
        return index;
    })();

    try {
        return await cachedIndexPromise;
    } catch (error) {
        cachedIndexPromise = null;
        cachedListId = null;
        throw error;
    }
}

export function getSkeletonMapListId() {
    return cachedListId;
}

export function clearSkeletonMapCache() {
    cachedIndexPromise = null;
    cachedListId = null;
}
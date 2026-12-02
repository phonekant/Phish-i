import { getTrustedDomains } from "./trustedDomains.js";
import { getSkeleton } from "./domainNormalizer.js";

export async function generateSkeletonMap() {

    const trustedDomains = await getTrustedDomains();

    const skeletonMap = new Map();

    for (const domain of trustedDomains) {

        // Generate UTS #39 skeleton

        const domainSkeleton = getSkeleton(domain);

        if (!domainSkeleton) {
            continue;
        }

        if (!skeletonMap.has(domainSkeleton)) {
            skeletonMap.set(domainSkeleton, []);
        }

        skeletonMap.get(domainSkeleton).push(domain);
    }

    return skeletonMap;
}
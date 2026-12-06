import { getSkeleton, normalizeHostname } from "./domainNormalizer.js";

/*
 * Build an index from UTS #39 skeleton to the original trusted hostnames.
 * Multiple domains may share one skeleton, so values are arrays.
 */
export function buildSkeletonIndex(trustedDomains) {
    const index = new Map();
    index.byLength = new Map();

    for (const rawDomain of trustedDomains) {
        let domain;
        try {
            domain = normalizeHostname(rawDomain);
        } catch {
            continue;
        }

        const domainSkeleton = getSkeleton(domain);
        if (!domainSkeleton) continue;

        let matches = index.get(domainSkeleton);
        if (!matches) {
            matches = [];
            index.set(domainSkeleton, matches);

            const length = Array.from(domainSkeleton).length;
            const bucket = index.byLength.get(length) || [];
            bucket.push(domainSkeleton);
            index.byLength.set(length, bucket);
        }

        if (!matches.includes(domain)) matches.push(domain);
    }

    return index;
}

export function findHomographMatches(hostname, skeletonIndex) {
    const normalizedHostname = normalizeHostname(hostname);
    const visitedSkeleton = getSkeleton(normalizedHostname);

    return {
        visitedSkeleton,
        matches: (skeletonIndex.get(visitedSkeleton) || [])
            .filter((domain) => domain !== normalizedHostname)
    };
}
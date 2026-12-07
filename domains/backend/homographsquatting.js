import { getSkeleton, normalizeHostname, toUnicodeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";

const trustedBrandSkeletonCache = new WeakMap();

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

function getTrustedBrandSkeletonIndex(skeletonIndex) {
    let brandIndex = trustedBrandSkeletonCache.get(skeletonIndex);
    if (brandIndex) return brandIndex;

    brandIndex = new Map();
    for (const trustedHostnames of skeletonIndex.values()) {
        for (const trustedHostname of trustedHostnames) {
            const registrableDomain = getRegistrableDomain(trustedHostname);
            if (!registrableDomain) continue;

            const brandLabel = registrableDomain.split(".")[0];
            const brandSkeleton = getSkeleton(brandLabel);
            const domains = brandIndex.get(brandSkeleton) || new Set();
            domains.add({ registrableDomain, brandLabel });
            brandIndex.set(brandSkeleton, domains);
        }
    }

    trustedBrandSkeletonCache.set(skeletonIndex, brandIndex);
    return brandIndex;
}

export function findHomographMatches(hostname, skeletonIndex) {
    const normalizedHostname = normalizeHostname(hostname);
    const visitedSkeleton = getSkeleton(normalizedHostname);
    const matches = new Set(
        (skeletonIndex.get(visitedSkeleton) || [])
            .filter((domain) => domain !== normalizedHostname)
    );

    // Also compare each subdomain label with trusted brand labels. This catches
    // cases such as раypal.example.net, where the confusable label is only one
    // part of the full hostname and therefore cannot have the trusted domain's
    // complete skeleton.
    const registrableDomain = getRegistrableDomain(normalizedHostname);
    if (registrableDomain) {
        const registrableLabelCount = registrableDomain.split(".").length;
        const subdomainLabels = normalizedHostname
            .split(".")
            .slice(0, -registrableLabelCount);

        if (subdomainLabels.length) {
            const brandSkeletonIndex = getTrustedBrandSkeletonIndex(skeletonIndex);
            for (const subdomainLabel of subdomainLabels) {
                let candidateSkeleton;
                let unicodeLabel;
                try {
                    candidateSkeleton = getSkeleton(subdomainLabel);
                    unicodeLabel = toUnicodeHostname(subdomainLabel).toLowerCase();
                } catch {
                    continue;
                }

                for (const { registrableDomain: trustedDomain, brandLabel } of
                    brandSkeletonIndex.get(candidateSkeleton) || []) {
                    // A literal brand label is handled by levelsquatting, not
                    // homographsquatting. This category requires confusable text.
                    if (unicodeLabel !== brandLabel && trustedDomain !== registrableDomain) {
                        matches.add(trustedDomain);
                    }
                }
            }
        }
    }

    return {
        visitedSkeleton,
        matches: [...matches]
    };
}

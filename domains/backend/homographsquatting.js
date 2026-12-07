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

    // Compare each subdomain label and the registrable-domain label with
    // trusted brand labels. This catches both раypal.example.net and
    // раypal.co, where the confusable brand portion does not make the entire
    // hostname share the trusted domain's complete skeleton.
    const registrableDomain = getRegistrableDomain(normalizedHostname);
    if (registrableDomain) {
        const registrableLabelCount = registrableDomain.split(".").length;
        const subdomainLabels = normalizedHostname
            .split(".")
            .slice(0, -registrableLabelCount);
        const candidateLabels = [
            ...subdomainLabels,
            registrableDomain.split(".")[0]
        ];

        const brandSkeletonIndex = getTrustedBrandSkeletonIndex(skeletonIndex);
        for (const candidateLabel of candidateLabels) {
            let candidateSkeleton;
            let unicodeLabel;
            try {
                candidateSkeleton = getSkeleton(candidateLabel);
                unicodeLabel = toUnicodeHostname(candidateLabel).toLowerCase();
            } catch {
                continue;
            }

            for (const { registrableDomain: trustedDomain, brandLabel } of
                brandSkeletonIndex.get(candidateSkeleton) || []) {
                // A literal brand label is handled by levelsquatting or TLD
                // variation, not homographsquatting. This requires confusable text.
                if (unicodeLabel !== brandLabel && trustedDomain !== registrableDomain) {
                    matches.add(trustedDomain);
                }
            }
        }
    }

    return {
        visitedSkeleton,
        matches: [...matches]
    };
}

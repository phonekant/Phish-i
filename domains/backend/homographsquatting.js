import { getSkeleton, normalizeHostname, toUnicodeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";

const trustedBrandSkeletonCache = new WeakMap();
const trustedLookalikeSkeletonCache = new WeakMap();
const trustedBrandLookalikeSkeletonCache = new WeakMap();

// Product-specific visual lookalikes are normalized after UTS #39 skeleton
// generation. The bundled UTS #39 data maps ASCII "0" to uppercase "O";
// lowercase it here so it compares equal to the "o" in brand names.
function getLookalikeSkeleton(hostname) {
    return getSkeleton(hostname).replaceAll("O", "o");
}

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

function getTrustedBrandLookalikeSkeletonIndex(skeletonIndex) {
    let brandIndex = trustedBrandLookalikeSkeletonCache.get(skeletonIndex);
    if (brandIndex) return brandIndex;

    brandIndex = new Map();
    for (const trustedHostnames of skeletonIndex.values()) {
        for (const trustedHostname of trustedHostnames) {
            const registrableDomain = getRegistrableDomain(trustedHostname);
            if (!registrableDomain) continue;

            const brandLabel = registrableDomain.split(".")[0];
            const brandSkeleton = getLookalikeSkeleton(brandLabel);
            const domains = brandIndex.get(brandSkeleton) || new Set();
            domains.add({ registrableDomain, brandLabel });
            brandIndex.set(brandSkeleton, domains);
        }
    }

    trustedBrandLookalikeSkeletonCache.set(skeletonIndex, brandIndex);
    return brandIndex;
}

function getTrustedLookalikeSkeletonIndex(skeletonIndex) {
    let lookalikeIndex = trustedLookalikeSkeletonCache.get(skeletonIndex);
    if (lookalikeIndex) return lookalikeIndex;

    lookalikeIndex = new Map();
    for (const trustedHostnames of skeletonIndex.values()) {
        for (const trustedHostname of trustedHostnames) {
            const lookalikeSkeleton = getLookalikeSkeleton(trustedHostname);
            const matches = lookalikeIndex.get(lookalikeSkeleton) || new Set();
            matches.add(trustedHostname);
            lookalikeIndex.set(lookalikeSkeleton, matches);
        }
    }

    trustedLookalikeSkeletonCache.set(skeletonIndex, lookalikeIndex);
    return lookalikeIndex;
}

export function findHomographMatches(hostname, skeletonIndex) {
    const normalizedHostname = normalizeHostname(hostname);
    const visitedSkeleton = getSkeleton(normalizedHostname);
    const matches = new Set(
        (skeletonIndex.get(visitedSkeleton) || [])
            .filter((domain) => domain !== normalizedHostname)
    );
    const homographsquattingVisualLookalikeMatches = new Set();

    // Apply the custom 0/o equivalence to full hostnames too, without
    // changing visitedSkeleton, which the typo matcher uses.
    const lookalikeSkeleton = getLookalikeSkeleton(normalizedHostname);
    for (const trustedDomain of
        getTrustedLookalikeSkeletonIndex(skeletonIndex).get(lookalikeSkeleton) || []) {
        if (trustedDomain !== normalizedHostname &&
            getSkeleton(trustedDomain) !== visitedSkeleton) {
            homographsquattingVisualLookalikeMatches.add(trustedDomain);
        }
    }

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

            const candidateLookalikeSkeleton = getLookalikeSkeleton(candidateLabel);
            const brandLookalikeIndex = getTrustedBrandLookalikeSkeletonIndex(skeletonIndex);
            for (const { registrableDomain: trustedDomain, brandLabel } of
                brandLookalikeIndex.get(candidateLookalikeSkeleton) || []) {
                if (unicodeLabel !== brandLabel &&
                    trustedDomain !== registrableDomain &&
                    getSkeleton(candidateLabel) !== getSkeleton(brandLabel)) {
                    homographsquattingVisualLookalikeMatches.add(trustedDomain);
                }
            }
        }
    }

    return {
        visitedSkeleton,
        matches: [...matches],
        homographsquattingVisualLookalikeMatches: [...homographsquattingVisualLookalikeMatches]
    };
}

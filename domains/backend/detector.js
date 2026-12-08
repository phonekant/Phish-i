import { normalizeHostname, getSkeleton } from "./domainNormalizer.js";
import { generateSkeletonMap } from "./skeletonMap.js";
import { buildSkeletonIndex, findHomographMatches } from "./homographsquatting.js";
import { findTypoMatches } from "./typosquatting.js";
import { scoreRisk } from "./riskScorer.js";
import { findCombosquattingMatches } from "./combosquatting.js";
import { findLevelsquattingMatches } from "./levelsquatting.js";
import { KNOWN_PHISHING_DOMAINS } from "../data/known-phishing-domains.js";

/*
 * Initial, configurable research threshold. This is a starting point for
 * evaluation, not a scientifically validated cutoff.
 */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.85;
export const DEFAULT_MAX_MATCHES = 10;

const skeletonIndexCache = new WeakMap();
function indexOf(trustedDomains) {
    if (!skeletonIndexCache.has(trustedDomains)) {
        skeletonIndexCache.set(trustedDomains, buildSkeletonIndex(trustedDomains));
    }
    return skeletonIndexCache.get(trustedDomains);
}

function isIPv4(hostname) {
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
}

function isIPv6(hostname) {
    return hostname.includes(":");
}

/*
 * Analyze the full hostname, including subdomains, against the Tranco list
 * configured with subdomains=true.
 */
export async function detectSpoofing(
    inputHostname,
    {
        similarityThreshold = DEFAULT_SIMILARITY_THRESHOLD,
        maxMatches = DEFAULT_MAX_MATCHES,
        trustedDomains
    } = {}
) {
    if (typeof similarityThreshold !== "number" ||
        similarityThreshold < 0 || similarityThreshold > 1) {
        throw new RangeError("similarityThreshold must be between 0 and 1.");
    }

    const hostname = normalizeHostname(inputHostname);

    if (isIPv4(hostname) || isIPv6(hostname)) {
        return {
            hostname,
            verdict: "not-a-domain",
            riskScore: 0,
            riskLevel: "unknown",
            homographsquattingMatches: [],
            homographsquattingVisualLookalikeMatches: [],
            typosquattingMatches: [],
            combosquattingMatches: [],
            levelsquattingMatches: [],
            knownPhishingMatches: [],
            impersonatedDomains: [],
            detectedIssues: [],
            explanation: "IP addresses are not evaluated by the domain lookalike detector."
        };
    }

    const knownPhishingEntry = KNOWN_PHISHING_DOMAINS.find(
        (entry) => entry.phishingDomain === hostname
    );

    if (knownPhishingEntry) {
        const knownPhishingMatch = {
            phishingDomain: knownPhishingEntry.phishingDomain,
            legitimateDomain: knownPhishingEntry.legitimateDomain
        };

        return {
            hostname,
            verdict: "known-phishing",
            riskScore: 100,
            riskLevel: "very-high",
            homographsquattingMatches: [],
            homographsquattingVisualLookalikeMatches: [],
            typosquattingMatches: [],
            combosquattingMatches: [],
            levelsquattingMatches: [],
            knownPhishingMatches: [knownPhishingMatch],
            impersonatedDomains: [knownPhishingEntry.legitimateDomain],
            detectedIssues: ["Known phishing domain"],
            explanation: `This hostname is in the known-phishing list and is associated with ${knownPhishingEntry.legitimateDomain}.`
        };
    }

    // Allow callers (including deterministic tests) to provide a trusted list
    // without fetching the live Tranco list.
    // Phish-i: the same list gives the same index. The worker passes the same top-10,000 array for
    // each website, so the index is built once and not for each check (about 90 ms each time).
    const skeletonIndex = trustedDomains === undefined
        ? await generateSkeletonMap()
        : indexOf(trustedDomains);

    // An exact hostname in the trusted list is treated as trusted.
    // Exact hostname matching avoids trusting attacker.example.com merely
    // because its string ends with a trusted domain name.
    const exactTrustedDomain =
        (skeletonIndex.get(getSkeleton(hostname)) || []).includes(hostname);

    if (exactTrustedDomain) {
        return {
            hostname,
            verdict: "trusted-domain",
            riskScore: 0,
            riskLevel: "low",
            homographsquattingMatches: [],
            homographsquattingVisualLookalikeMatches: [],
            typosquattingMatches: [],
            combosquattingMatches: [],
            levelsquattingMatches: [],
            knownPhishingMatches: [],
            impersonatedDomains: [],
            detectedIssues: [],
            explanation: "This exact hostname appears in the Tranco trusted-domain list."
        };
    }

    const {
        visitedSkeleton,
        matches: homographsquattingMatches,
        homographsquattingVisualLookalikeMatches
    } =
        findHomographMatches(hostname, skeletonIndex);

    const combosquattingMatches = findCombosquattingMatches(
        hostname,
        skeletonIndex
    );
    const levelsquattingMatches = findLevelsquattingMatches(
        hostname,
        skeletonIndex
    );
    const onlyLowConfidenceComboMatches = combosquattingMatches.length > 0 &&
        combosquattingMatches.every((match) =>
            match.brandMatchType === "visual-lookalike" || match.termMatchType === "skeleton"
        );

    const typosquattingMatches = findTypoMatches(
        visitedSkeleton,
        skeletonIndex,
        similarityThreshold,
        maxMatches
    ).filter((match) => !homographsquattingMatches.includes(match.domain));

    const risk = scoreRisk({
        homographsquattingMatches,
        homographsquattingVisualLookalikeMatches,
        typosquattingMatches,
        combosquattingMatches,
        levelsquattingMatches
    });
    const detectedIssues = [];

    if (homographsquattingMatches.length) {
        detectedIssues.push("Homographsquatting: UTS #39 confusable hostname");
    }
    if (homographsquattingVisualLookalikeMatches.length) {
        detectedIssues.push("Custom visual lookalike: ASCII zero resembles the letter o");
    }
    if (typosquattingMatches.length) {
        detectedIssues.push("Typosquatting: High domain-string similarity");
    }
    if (combosquattingMatches.length) {
        detectedIssues.push(onlyLowConfidenceComboMatches
            ? "Combosquatting: Brand or added term matched through a custom visual-lookalike skeleton"
            : "Combosquatting: Website/brand name combined with extra domain terms");
    }
    if (levelsquattingMatches.length) {
        detectedIssues.push("Levelsquatting: Trusted domain or website/brand embedded in subdomain");
    }

    let explanation;
    if (homographsquattingMatches.length) {
        explanation =
            "The hostname or one of its subdomain labels has the same UTS #39 skeleton as a trusted hostname or brand label. This is a strong homographsquatting signal, but automated matching is not proof of malicious intent.";
    } else if (levelsquattingMatches.length) {
        explanation = levelsquattingMatches.some((match) => match.matchType === "levelsquatting: full hostname in domain")
            ? "A trusted hostname appears in the subdomain portion of a different registrable domain. This may indicate levelsquatting, but automated matching is not proof of malicious intent."
            : "A trusted website/brand label appears as a subdomain of a different registrable domain. This is a weaker impersonation signal, yet it still may indicate levelsquatting. However, automated matching is not proof of malicious intent.";
    } else if (typosquattingMatches.length) {
        explanation =
            "The hostname is highly similar to one or more trusted hostnames. This may indicate typosquatting, but similarity alone does not establish malicious intent.";
    } else if (combosquattingMatches.length) {
        explanation = onlyLowConfidenceComboMatches
            ? "The domain combines a trusted brand name with a brand or added term matched through a custom visual-lookalike skeleton. This is a lower-confidence combosquatting signal, yet still might indicate combosquatting. However, automated matching is not proof of malicious intent."
            : "The domain combines a trusted brand name with extra terms. This may indicate combosquatting, but automated matching is not proof of malicious intent.";
    } else if (homographsquattingVisualLookalikeMatches.length) {
        explanation =
            "A custom visual-lookalike rule matched ASCII zero to the letter o. This is a strong homographsquatting signal, but is a lower-confidence signal than a UTS #39 skeleton match and is not proof of malicious intent.";
    } else {
        explanation =
            "No matching trusted hostname was found using the current UTS #39 and similarity checks. This does not establish that the website is safe.";
    }

    return {
        hostname,
        verdict: risk.verdict,
        riskScore: risk.riskScore,
        riskLevel: risk.riskLevel,
        homographsquattingMatches,
        homographsquattingVisualLookalikeMatches,
        typosquattingMatches,
        combosquattingMatches,
        levelsquattingMatches,
        knownPhishingMatches: [],
        impersonatedDomains: [
            ...new Set([
                ...homographsquattingMatches,
                ...homographsquattingVisualLookalikeMatches,
                ...typosquattingMatches.map((match) => match.domain),
                ...combosquattingMatches.map((match) => match.domain),
                ...levelsquattingMatches.map((match) => match.domain)
            ])
        ],
        visitedSkeleton,
        similarityThreshold,
        detectedIssues,
        explanation
    };
}

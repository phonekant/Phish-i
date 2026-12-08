import { getSkeleton, normalizeHostname, toUnicodeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";
import { damerauLevenshteinDistance } from "./similarity.js";

// Common terms used to make a brand plus extra word when there is no separator.
const COMBO_TERMS = new Set([
    "account", "accounts", "alert", "app", "auth", "bank", "banking", "billing", "buy",
    "card", "cards", "center", "chat", "client", "com", "customer", "delivery", "device", 
    "event", "find", "findmyphone", "fmi", "gift", "help", "info", "live", "location", 
    "log", "login", "mail", "map", "maps", "my", "nitro", "online", "pay", "payment", 
    "payments", "portal", "secure", "security", "service", "services", "shop", "signin", 
    "support", "supports", "track", "tracking", "update", "verify", "verification", "wallet", 
    "web", "www", "activate", "activation", "admin", "administrator", "authentication", "authorize", 
    "authorization", "credential", "credentials", "identity", "member", "membership", "profile", 
    "register", "registration", "reset", "password", "recover", "recovery", "unlock", "username",
    "2fa", "mfa", "confirm", "confirmation", "fraud", "fraudalert", "protect", "protection", "suspend",
    "suspended", "suspension", "warning", "notice", "notification", "validate", "validation", 
    "checkout", "deposit", "invoice", "invoices", "refund", "refunds", "transfer", "transaction",
    "transactions", "statement", "statements", "withdraw", "withdrawal", "contact", "contactus", "faq", 
    "feedback", "helpdesk", "hotline", "customerservice", "customercare", "representative", "ticket", 
    "tickets", "download", "downloads", "install", "installer", "software", "mobile", "desktop", 
    "application", "applications", "upgrade", "upgrades", "address", "courier", "customs", "package",
    "parcel", "shipment", "shipments", "shipping", "postal", "redelivery", "return", "returns", 
    "waybill", "bonus", "claim", "claims", "coupon", "coupons", "discount", "discounts", "giveaway", 
    "offer", "offers", "prize", "prizes", "reward", "rewards", "redeem", "redemption", "voucher", 
    "vouchers", "official", "website", "homepage", "access", "connect", "connection", "dashboard", 
    "myaccount", "webmail", "onlinebanking", "alerts", "docs", "code", "codes", "ads"
]);

const ORDERED_TERMS = [...COMBO_TERMS].sort((a, b) => b.length - a.length);
const ORDERED_LITERAL_TERMS = ORDERED_TERMS.map((term) => ({ value: term, term }));

function getComboTermSkeleton(value) {
    // DNS names are case-insensitive. The bundled UTS #39 table maps ASCII
    // zero to uppercase O, so fold that skeleton output to lowercase o too.
    return getSkeleton(value).replaceAll("O", "o");
}

const ORDERED_SKELETON_TERMS = [...COMBO_TERMS]
    .map((term) => ({ value: getComboTermSkeleton(term), term }))
    .sort((a, b) => b.value.length - a.value.length || a.term.localeCompare(b.term));

const brandIndexCache = new WeakMap();
const brandSkeletonCache = new WeakMap();

function getBrandLabel(registrableDomain) {
    return registrableDomain.split(".")[0];
}

function parseWithTerms(value, terms) {
    const memo = new Map();

    function parseFrom(offset) {
        if (offset === value.length) return [];
        if (memo.has(offset)) return memo.get(offset);

        for (const { value: termValue, term } of terms) {
            if (!value.startsWith(termValue, offset)) continue;

            const remainingTerms = parseFrom(offset + termValue.length);
            if (remainingTerms !== null) {
                const result = [term, ...remainingTerms];
                memo.set(offset, result);
                return result;
            }
        }

        memo.set(offset, null);
        return null;
    }

    return parseFrom(0);
}

function splitIntoComboTerms(value) {
    if (!value) return null;

    const literalTerms = parseWithTerms(
        value,
        ORDERED_LITERAL_TERMS
    );
    if (literalTerms !== null) {
        return { terms: literalTerms, matchType: "literal" };
    }

    let candidateSkeleton;
    try {
        candidateSkeleton = getComboTermSkeleton(value);
    } catch {
        return null;
    }

    const skeletonTerms = parseWithTerms(candidateSkeleton, ORDERED_SKELETON_TERMS);
    return skeletonTerms === null
        ? null
        : { terms: skeletonTerms, matchType: "skeleton" };
}

function parseTermSide(side) {
    if (!side) return { terms: [], matchType: "literal" };
    const parts = side.split("-").filter(Boolean);
    const parsed = parts.map(splitIntoComboTerms);
    if (parsed.some((terms) => terms === null)) return null;
    return {
        terms: parsed.flatMap((entry) => entry.terms),
        matchType: parsed.some((entry) => entry.matchType === "skeleton")
            ? "skeleton"
            : "literal"
    };
}

/*
 * The brand-sized segments of a label: each part of the label where everything
 * before and after it is made of recognized combo terms (at least one term).
 * In the order that the matcher tries them: by start, then by length.
 */
function getLabelSegments(candidateLabel) {
    let labelCharacters;
    try {
        labelCharacters = Array.from(toUnicodeHostname(candidateLabel).toLowerCase());
    } catch {
        return [];
    }

    const segments = [];
    for (let start = 0; start < labelCharacters.length; start++) {
        for (let length = 1; start + length <= labelCharacters.length; length++) {
            const termsBefore = parseTermSide(labelCharacters.slice(0, start).join(""));
            const termsAfter = parseTermSide(labelCharacters.slice(start + length).join(""));
            if (termsBefore === null || termsAfter === null ||
                termsBefore.terms.length + termsAfter.terms.length === 0) {
                continue;
            }

            const candidateBrand = labelCharacters.slice(start, start + length).join("");
            try {
                segments.push({
                    candidateBrand,
                    length,
                    skeleton: getSkeleton(candidateBrand),
                    lookalikeSkeleton: getComboTermSkeleton(candidateBrand),
                    addedTerms: [...termsBefore.terms, ...termsAfter.terms],
                    termMatchType: termsBefore.matchType === "skeleton" || termsAfter.matchType === "skeleton"
                        ? "skeleton"
                        : "literal"
                });
            } catch {
                continue;
            }
        }
    }
    return segments;
}

/*
 * The first segment that matches the brand: the same skeleton, or (for brands
 * of 6 or more characters) a skeleton one edit away. The segment length must be
 * within one character of the brand length.
 */
function getBrandAndTermsMatch(segments, brandLabel, skeletonData) {
    const trustedLength = Array.from(brandLabel).length;
    const trustedSkeleton = skeletonData.skeletonOf.get(brandLabel);
    const trustedLookalikeSkeleton = skeletonData.lookalikeSkeletonOf.get(brandLabel);

    for (const {
        candidateBrand,
        length,
        skeleton,
        lookalikeSkeleton,
        addedTerms,
        termMatchType
    } of segments) {
        if (length < Math.max(1, trustedLength - 1) || length > trustedLength + 1) continue;

        if (skeleton === trustedSkeleton) {
            return {
                addedTerms,
                brandMatchType: candidateBrand === brandLabel ? "exact" : "homograph",
                termMatchType
            };
        }

        if (lookalikeSkeleton === trustedLookalikeSkeleton) {
            return { addedTerms, brandMatchType: "visual-lookalike", termMatchType };
        }

        // Keep typo-tolerant combo matching conservative. A single edit
        // is accepted only for longer brands; compare the standard UTS #39
        // skeletons so the custom 0/o rule doesn't loosen typo matching.
        if (trustedLength >= 6 && length >= 6 &&
            damerauLevenshteinDistance(skeleton, trustedSkeleton) === 1) {
            return { addedTerms, brandMatchType: "typo", termMatchType };
        }
    }
    return null;
}

/*
 * Brand labels by skeleton, so a segment finds its brands with a lookup and
 * not with a loop over all brands. The alphabet is for the one-edit search.
 */
function getBrandSkeletonIndex(brandIndex) {
    let data = brandSkeletonCache.get(brandIndex);
    if (data) return data;

    const bySkeleton = new Map();
    const skeletonOf = new Map();
    const byLookalikeSkeleton = new Map();
    const lookalikeSkeletonOf = new Map();
    const alphabet = new Set();
    for (const brandLabel of brandIndex.keys()) {
        let trustedSkeleton;
        let trustedLookalikeSkeleton;
        try {
            trustedSkeleton = getSkeleton(brandLabel);
            trustedLookalikeSkeleton = getComboTermSkeleton(brandLabel);
        } catch {
            continue;
        }
        skeletonOf.set(brandLabel, trustedSkeleton);
        lookalikeSkeletonOf.set(brandLabel, trustedLookalikeSkeleton);
        const brands = bySkeleton.get(trustedSkeleton) || [];
        brands.push(brandLabel);
        bySkeleton.set(trustedSkeleton, brands);
        const lookalikeBrands = byLookalikeSkeleton.get(trustedLookalikeSkeleton) || [];
        lookalikeBrands.push(brandLabel);
        byLookalikeSkeleton.set(trustedLookalikeSkeleton, lookalikeBrands);
        for (const character of trustedSkeleton) alphabet.add(character);
    }

    data = {
        bySkeleton,
        skeletonOf,
        byLookalikeSkeleton,
        lookalikeSkeletonOf,
        alphabet: [...alphabet]
    };
    brandSkeletonCache.set(brandIndex, data);
    return data;
}

// Each string one edit (Damerau-Levenshtein) away from the skeleton.
function oneEditAway(skeleton, alphabet) {
    const characters = Array.from(skeleton);
    const out = new Set();
    for (let i = 0; i <= characters.length; i++) {
        const before = characters.slice(0, i).join("");
        const after = characters.slice(i).join("");
        const rest = characters.slice(i + 1).join("");
        for (const character of alphabet) out.add(before + character + after);
        if (i < characters.length) {
            out.add(before + rest);
            for (const character of alphabet) out.add(before + character + rest);
        }
        if (i + 1 < characters.length) {
            out.add(before + characters[i + 1] + characters[i] + characters.slice(i + 2).join(""));
        }
    }
    return out;
}

// The brands that a segment can match: the same skeleton or one edit away.
function getCandidateBrands(segments, skeletonData) {
    const { bySkeleton, byLookalikeSkeleton, alphabet } = skeletonData;
    const brands = new Set();
    for (const { skeleton, lookalikeSkeleton, length } of segments) {
        for (const brandLabel of bySkeleton.get(skeleton) || []) brands.add(brandLabel);
        for (const brandLabel of byLookalikeSkeleton.get(lookalikeSkeleton) || []) {
            brands.add(brandLabel);
        }
        if (length < 6) continue;
        for (const nearSkeleton of oneEditAway(skeleton, alphabet)) {
            for (const brandLabel of bySkeleton.get(nearSkeleton) || []) brands.add(brandLabel);
        }
    }
    return brands;
}

function buildBrandIndex(trustedDomains) {
    const index = new Map();

    for (const rawTrustedDomain of trustedDomains) {
        let trustedHostname;
        try {
            trustedHostname = normalizeHostname(rawTrustedDomain);
        } catch {
            continue;
        }

        const legitimateDomain = getRegistrableDomain(trustedHostname);
        if (!legitimateDomain) continue;

        const brandLabel = getBrandLabel(legitimateDomain);
        if (!brandLabel) continue;

        const domains = index.get(brandLabel) || new Set();
        domains.add(legitimateDomain);
        index.set(brandLabel, domains);
    }

    return index;
}

function getBrandIndex(trustedDomainSource) {
    if ((typeof trustedDomainSource !== "object" || trustedDomainSource === null) ||
        (!(trustedDomainSource instanceof Map) && !Array.isArray(trustedDomainSource))) {
        throw new TypeError("trusted domains must be an array or skeleton index.");
    }

    let index = brandIndexCache.get(trustedDomainSource);
    if (index) return index;

    const trustedDomains = trustedDomainSource instanceof Map
        ? [...trustedDomainSource.values()].flat()
        : trustedDomainSource;
    index = buildBrandIndex(trustedDomains);
    brandIndexCache.set(trustedDomainSource, index);
    return index;
}

/*
 * Find a trusted brand label combined with extra terms in either the
 * registrable label or a subdomain label, e.g. amazon-support.com or
 * google-recovery.example.org.
 */
export function findCombosquattingMatches(hostname, trustedDomainSource) {
    const normalizedHostname = normalizeHostname(hostname);
    const brandIndex = getBrandIndex(trustedDomainSource);
    const candidateDomain = getRegistrableDomain(normalizedHostname);
    if (!candidateDomain) return [];
    const candidateLabel = getBrandLabel(candidateDomain);
    const registrableLabelCount = candidateDomain.split(".").length;
    const subdomainLabels = normalizedHostname
        .split(".")
        .slice(0, -registrableLabelCount);
    const candidateLabels = [
        ...subdomainLabels.map((label) => ({ label, location: "subdomain" })),
        { label: candidateLabel, location: "registrable-domain" }
    ];
    const matches = [];
    const seen = new Set();

    for (const { label, location } of candidateLabels) {
        const segments = getLabelSegments(label);
        const skeletonData = getBrandSkeletonIndex(brandIndex);
        for (const brandLabel of getCandidateBrands(segments, skeletonData)) {
            const brandAndTermsMatch = getBrandAndTermsMatch(
                segments, brandLabel, skeletonData
            );
            const legitimateDomains = brandIndex.get(brandLabel);
            if (!legitimateDomains || !brandAndTermsMatch) {
                continue;
            }

            const { addedTerms, brandMatchType, termMatchType } = brandAndTermsMatch;

            for (const legitimateDomain of legitimateDomains) {
                if (legitimateDomain === candidateDomain) continue;

                const key = `${legitimateDomain}\u0000${label}\u0000${location}`;
                if (seen.has(key)) continue;
                seen.add(key);

                matches.push({
                    domain: legitimateDomain,
                    matchType: "combosquatting",
                    addedTerms,
                    termMatchType,
                    brandMatchType,
                    matchedLabel: label,
                    location
                });
            }
        }
    }

    return matches.sort((a, b) => a.domain.localeCompare(b.domain));
}

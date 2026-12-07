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
    "myaccount", "webmail", "onlinebanking", "alerts"
]);

const brandIndexCache = new WeakMap();

function getBrandLabel(registrableDomain) {
    return registrableDomain.split(".")[0];
}

function splitIntoComboTerms(value) {
    if (!value) return null;

    const orderedTerms = [...COMBO_TERMS].sort((a, b) => b.length - a.length);
    const memo = new Map();

    function parseFrom(offset) {
        if (offset === value.length) return [];
        if (memo.has(offset)) return memo.get(offset);

        for (const term of orderedTerms) {
            if (!value.startsWith(term, offset)) continue;

            const remainingTerms = parseFrom(offset + term.length);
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

function parseTermSide(side) {
    if (!side) return [];
    const parts = side.split("-").filter(Boolean);
    const parsed = parts.map(splitIntoComboTerms);
    if (parsed.some((terms) => terms === null)) return null;
    return parsed.flat();
}

function getBrandAndTermsMatch(candidateLabel, brandLabel) {
    let unicodeLabel;
    let trustedSkeleton;
    try {
        unicodeLabel = toUnicodeHostname(candidateLabel).toLowerCase();
        trustedSkeleton = getSkeleton(brandLabel);
    } catch {
        return null;
    }

    const labelCharacters = Array.from(unicodeLabel);
    const trustedLength = Array.from(brandLabel).length;
    const minCandidateLength = Math.max(1, trustedLength - 1);
    const maxCandidateLength = trustedLength + 1;

    // Try a brand-sized segment of the label. Everything before and after it
    // must be composed entirely of recognized combo terms.
    for (let start = 0; start < labelCharacters.length; start++) {
        for (let length = minCandidateLength;
            length <= maxCandidateLength && start + length <= labelCharacters.length;
            length++) {
            const candidateBrand = labelCharacters.slice(start, start + length).join("");
            const termsBefore = parseTermSide(labelCharacters.slice(0, start).join(""));
            const termsAfter = parseTermSide(labelCharacters.slice(start + length).join(""));

            if (termsBefore === null || termsAfter === null ||
                termsBefore.length + termsAfter.length === 0) {
                continue;
            }

            let candidateSkeleton;
            try {
                candidateSkeleton = getSkeleton(candidateBrand);
            } catch {
                continue;
            }

            if (candidateSkeleton === trustedSkeleton) {
                return {
                    addedTerms: [...termsBefore, ...termsAfter],
                    brandMatchType: candidateBrand === brandLabel ? "exact" : "homograph"
                };
            }

            // Keep typo-tolerant combo matching conservative. A single edit
            // is accepted only for longer brands; short brands rely on exact
            // text or an exact UTS #39 skeleton match.
            if (trustedLength >= 6 && length >= 6 &&
                damerauLevenshteinDistance(candidateSkeleton, trustedSkeleton) === 1) {
                return {
                    addedTerms: [...termsBefore, ...termsAfter],
                    brandMatchType: "typo"
                };
            }
        }
    }

    return null;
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
        for (const brandLabel of brandIndex.keys()) {
            const brandAndTermsMatch = getBrandAndTermsMatch(label, brandLabel);
            const legitimateDomains = brandIndex.get(brandLabel);
            if (!legitimateDomains || !brandAndTermsMatch) {
                continue;
            }

            const { addedTerms, brandMatchType } = brandAndTermsMatch;

            for (const legitimateDomain of legitimateDomains) {
                if (legitimateDomain === candidateDomain) continue;

                const key = `${legitimateDomain}\u0000${label}\u0000${location}`;
                if (seen.has(key)) continue;
                seen.add(key);

                matches.push({
                    domain: legitimateDomain,
                    matchType: "combosquatting",
                    addedTerms,
                    brandMatchType,
                    matchedLabel: label,
                    location
                });
            }
        }
    }

    return matches.sort((a, b) => a.domain.localeCompare(b.domain));
}

import { normalizeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";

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
    "myaccount", "webmail", "onlinebanking"
]);

const brandIndexCache = new WeakMap();

function getBrandLabel(registrableDomain) {
    return registrableDomain.split(".")[0];
}

function splitIntoComboTerms(value) {
    if (!value) return null;

    const terms = [];
    let remaining = value;

    while (remaining.length > 0) {
        const matchingTerm = [...COMBO_TERMS]
            .filter((term) => remaining.startsWith(term))
            .sort((a, b) => b.length - a.length)[0];

        if (!matchingTerm) return null;

        terms.push(matchingTerm);
        remaining = remaining.slice(matchingTerm.length);
    }

    return terms.length > 0 ? terms : null;
}

function getAddedTerms(candidateLabel, brandLabel) {
    if (candidateLabel === brandLabel) return null;

    const tokens = candidateLabel.split("-").filter(Boolean);

    // Brand first, followed by recognized combo terms.
    if (
        tokens[0] === brandLabel &&
        tokens.length > 1 &&
        tokens.slice(1).every((token) => COMBO_TERMS.has(token))
    ) {
        return tokens.slice(1);
    }

    // Recognized combo terms first, followed by the brand.
    if (
        tokens.at(-1) === brandLabel &&
        tokens.length > 1 &&
        tokens.slice(0, -1).every((token) => COMBO_TERMS.has(token))
    ) {
        return tokens.slice(0, -1);
    }

    // Joined forms: brand followed by one or more recognized terms.
    if (candidateLabel.startsWith(brandLabel)) {
        const remaining = candidateLabel.slice(brandLabel.length);
        const terms = splitIntoComboTerms(remaining);

        if (terms) return terms;
    }

    // Joined forms: one or more recognized terms followed by brand.
    if (candidateLabel.endsWith(brandLabel)) {
        const remaining = candidateLabel.slice(
            0,
            candidateLabel.length - brandLabel.length
        );
        const terms = splitIntoComboTerms(remaining);

        if (terms) return terms;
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

function candidateBrandParts(candidateLabel) {
    const candidates = [];
    const tokens = candidateLabel.split("-").filter(Boolean);

    if (tokens.length > 1) {
        if (tokens[0]) candidates.push({
            brandLabel: tokens[0],
            addedTerms: tokens.slice(1)
        });
        if (tokens.at(-1) && tokens.slice(0, -1).every((token) => COMBO_TERMS.has(token))) {
            candidates.push({
                brandLabel: tokens.at(-1),
                addedTerms: tokens.slice(0, -1)
            });
        }
    }

    // Joined forms are only accepted when the extra portion is a known
    // account, support, payment, or service term.
    for (const term of COMBO_TERMS) {
        if (candidateLabel.endsWith(term) && candidateLabel.length > term.length) {
            candidates.push({
                brandLabel: candidateLabel.slice(0, -term.length),
                addedTerms: [term]
            });
        }
        if (candidateLabel.startsWith(term) && candidateLabel.length > term.length) {
            candidates.push({
                brandLabel: candidateLabel.slice(term.length),
                addedTerms: [term]
            });
        }
    }

    return candidates;
}

/*
 * Find a trusted brand label combined with extra terms in the visited
 * hostname's registrable label, e.g. amazon-support.com. Brand names appearing
 * only in subdomains are deliberately left to level-squatting detection.
 */
export function findCombosquattingMatches(hostname, trustedDomainSource) {
    const normalizedHostname = normalizeHostname(hostname);
    const brandIndex = getBrandIndex(trustedDomainSource);
    const candidateDomain = getRegistrableDomain(normalizedHostname);
    if (!candidateDomain) return [];
    const candidateLabel = getBrandLabel(candidateDomain);
    const matches = [];
    const seen = new Set();

    for (const { brandLabel, addedTerms } of candidateBrandParts(candidateLabel)) {
        const legitimateDomains = brandIndex.get(brandLabel);
        if (!legitimateDomains || !addedTerms.length || getAddedTerms(candidateLabel, brandLabel) === null) {
            continue;
        }

        for (const legitimateDomain of legitimateDomains) {
            if (legitimateDomain === candidateDomain) continue;

            const key = `${legitimateDomain}\u0000${addedTerms.join("-")}`;
            if (seen.has(key)) continue;
            seen.add(key);

            matches.push({
                domain: legitimateDomain,
                matchType: "combosquatting",
                addedTerms
            });
        }
    }

    return matches.sort((a, b) => a.domain.localeCompare(b.domain));
}

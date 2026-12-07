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

function getAddedTerms(candidateLabel, brandLabel) {
    if (candidateLabel === brandLabel) return null;

    const parseTermSide = (side) => {
        if (!side) return [];
        const parts = side.split("-").filter(Boolean);
        const parsed = parts.map(splitIntoComboTerms);
        if (parsed.some((terms) => terms === null)) return null;
        return parsed.flat();
    };

    // Find the trusted brand anywhere in the label. Every character outside
    // the brand must be accounted for by one or more recognized combo terms.
    // This allows forms such as accountsecurityfacebook and
    // facebookaccountsecurity, as well as terms on both sides of the brand.
    let position = candidateLabel.indexOf(brandLabel);
    while (position !== -1) {
        const before = parseTermSide(candidateLabel.slice(0, position));
        const after = parseTermSide(candidateLabel.slice(position + brandLabel.length));

        if (before !== null && after !== null && before.length + after.length > 0) {
            return [...before, ...after];
        }

        position = candidateLabel.indexOf(brandLabel, position + 1);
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
            const addedTerms = getAddedTerms(label, brandLabel);
            const legitimateDomains = brandIndex.get(brandLabel);
            if (!legitimateDomains || !addedTerms?.length) {
                continue;
            }

            for (const legitimateDomain of legitimateDomains) {
                if (legitimateDomain === candidateDomain) continue;

                const key = `${legitimateDomain}\u0000${label}\u0000${location}`;
                if (seen.has(key)) continue;
                seen.add(key);

                matches.push({
                    domain: legitimateDomain,
                    matchType: "combosquatting",
                    addedTerms,
                    matchedLabel: label,
                    location
                });
            }
        }
    }

    return matches.sort((a, b) => a.domain.localeCompare(b.domain));
}

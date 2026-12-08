import { normalizeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";

const trustedDomainDataCache = new WeakMap();
const GENERIC_SUBDOMAIN_LABELS = new Set(["www"]);

function getTrustedDomainData(trustedDomainSource) {
    if ((typeof trustedDomainSource !== "object" || trustedDomainSource === null) ||
        (!(trustedDomainSource instanceof Map) && !Array.isArray(trustedDomainSource))) {
        throw new TypeError("trusted domains must be an array or skeleton index.");
    }

    let data = trustedDomainDataCache.get(trustedDomainSource);
    if (data) return data;

    const rawDomains = trustedDomainSource instanceof Map
        ? [...trustedDomainSource.values()].flat()
        : trustedDomainSource;
    const hostnames = new Set();
    const registrableDomains = new Set();
    const domainsByBrandLabel = new Map();

    for (const rawDomain of rawDomains) {
        try {
            const hostname = normalizeHostname(rawDomain);
            hostnames.add(hostname);

            const registrableDomain = getRegistrableDomain(hostname);
            if (!registrableDomain) continue;

            registrableDomains.add(registrableDomain);
            const brandLabel = registrableDomain.split(".")[0];
            // Public-suffix entries such as googleapis.com can make
            // www.googleapis.com appear registrable. Do not index "www"
            // as if it were a brand for the weaker brand-only subdomain check.
            if (GENERIC_SUBDOMAIN_LABELS.has(brandLabel)) continue;
            const domains = domainsByBrandLabel.get(brandLabel) || new Set();
            domains.add(registrableDomain);
            domainsByBrandLabel.set(brandLabel, domains);
        } catch {
            // Ignore invalid entries in the trusted-domain source.
        }
    }

    data = { hostnames, registrableDomains, domainsByBrandLabel };
    trustedDomainDataCache.set(trustedDomainSource, data);
    return data;
}

/*
 * Detect full trusted hostnames embedded in subdomains (stronger evidence),
 * and trusted brand labels used alone as subdomains (weaker evidence). The PSL
 * boundary keeps legitimate hosts such as login.paypal.com out of this check.
 */
export function findLevelsquattingMatches(hostname, trustedDomainSource) {
    const normalizedHostname = normalizeHostname(hostname);
    const registrableDomain = getRegistrableDomain(normalizedHostname);
    if (!registrableDomain) return [];

    const { hostnames, registrableDomains, domainsByBrandLabel } =
        getTrustedDomainData(trustedDomainSource);
    if (registrableDomains.has(registrableDomain)) return [];

    const labels = normalizedHostname.split(".");
    const registrableLabelCount = registrableDomain.split(".").length;
    const subdomainLabels = labels.slice(0, -registrableLabelCount);
    if (subdomainLabels.length === 0) return [];

    const matches = new Map();
    const strongRegistrableDomains = new Set();

    // Match complete trusted hostname sequences, such as paypal.com.
    for (let start = 0; start < subdomainLabels.length; start++) {
        for (let end = start + 2; end <= subdomainLabels.length; end++) {
            const candidateTrustedHostname = subdomainLabels.slice(start, end).join(".");
            if (!hostnames.has(candidateTrustedHostname)) continue;

            matches.set(candidateTrustedHostname, {
                domain: candidateTrustedHostname,
                matchType: "levelsquatting: full hostname in domain",
                registrableDomain
            });

            const trustedRegistrableDomain = getRegistrableDomain(candidateTrustedHostname);
            if (trustedRegistrableDomain) strongRegistrableDomains.add(trustedRegistrableDomain);
        }
    }

    // Also flag an exact trusted brand label by itself, even if its TLD is
    // omitted: netflix.attacker.com.br can match the trusted brand netflix.com.
    for (const subdomainLabel of subdomainLabels) {
        if (GENERIC_SUBDOMAIN_LABELS.has(subdomainLabel)) continue;
        const trustedDomains = domainsByBrandLabel.get(subdomainLabel);
        if (!trustedDomains) continue;

        for (const trustedDomain of trustedDomains) {
            if (strongRegistrableDomains.has(trustedDomain)) continue;
            matches.set(trustedDomain, {
                domain: trustedDomain,
                matchType: "levelsquatting: website/brand name in subdomain",
                registrableDomain
            });
        }
    }

    return [...matches.values()].sort((a, b) => a.domain.localeCompare(b.domain));
}

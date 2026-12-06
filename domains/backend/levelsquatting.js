import { normalizeHostname } from "./domainNormalizer.js";
import { getRegistrableDomain } from "./publicSuffix.js";

const trustedHostnameSetCache = new WeakMap();

function getTrustedHostnames(trustedDomainSource) {
    if ((typeof trustedDomainSource !== "object" || trustedDomainSource === null) ||
        (!(trustedDomainSource instanceof Map) && !Array.isArray(trustedDomainSource))) {
        throw new TypeError("trusted domains must be an array or skeleton index.");
    }

    let hostnames = trustedHostnameSetCache.get(trustedDomainSource);
    if (hostnames) return hostnames;

    const rawDomains = trustedDomainSource instanceof Map
        ? [...trustedDomainSource.values()].flat()
        : trustedDomainSource;

    hostnames = new Set();
    for (const rawDomain of rawDomains) {
        try {
            hostnames.add(normalizeHostname(rawDomain));
        } catch {
            // Ignore invalid entries in the trusted-domain source.
        }
    }

    trustedHostnameSetCache.set(trustedDomainSource, hostnames);
    return hostnames;
}

/*
 * Detect a trusted hostname placed in the subdomain portion of a different
 * registrable domain, e.g. paypal.com.secure.example.net. The PSL boundary
 * keeps legitimate hosts such as login.paypal.com out of this category.
 */
export function findLevelsquattingMatches(hostname, trustedDomainSource) {
    const normalizedHostname = normalizeHostname(hostname);
    const registrableDomain = getRegistrableDomain(normalizedHostname);
    if (!registrableDomain) return [];

    const trustedHostnames = getTrustedHostnames(trustedDomainSource);
    if (trustedHostnames.has(registrableDomain)) return [];

    const labels = normalizedHostname.split(".");
    const registrableLabelCount = registrableDomain.split(".").length;
    const subdomainLabels = labels.slice(0, -registrableLabelCount);
    if (subdomainLabels.length < 2) return [];

    const matches = new Set();

    // Match whole label sequences only; don't match arbitrary substrings.
    for (let start = 0; start < subdomainLabels.length; start++) {
        for (let end = start + 2; end <= subdomainLabels.length; end++) {
            const candidateTrustedHostname = subdomainLabels.slice(start, end).join(".");
            if (trustedHostnames.has(candidateTrustedHostname)) {
                matches.add(candidateTrustedHostname);
            }
        }
    }

    return [...matches]
        .sort((a, b) => a.localeCompare(b))
        .map((domain) => ({
            domain,
            matchType: "levelsquatting",
            registrableDomain
        }));
}

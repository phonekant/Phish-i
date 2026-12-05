import { skeleton } from "./unconfusables/dist/index.mjs";
import { decodePunycodeDomain } from "./punycodeUtils.js";

/*
 * Normalize a hostname and generate its UTS #39 skeleton.
 * The full hostname is used (including subdomains), matching the Tranco
 * subdomains list. A trailing DNS root dot is ignored.
 */

export function normalizeHostname(hostname) {
    if (typeof hostname !== "string" || !hostname.trim()) {
        throw new TypeError("A non-empty hostname is required.");
    }

    let normalized = hostname.trim().toLowerCase();

    // Accept a URL as a convenience, but detector.js normally receives a host.
    if (normalized.includes("://")) {
        normalized = new URL(normalized).hostname.toLowerCase();
    }

    normalized = normalized.replace(/\.$/, "");

    // Convert raw Unicode IDNs to their ASCII/Punycode hostname form. Browser
    // URL.hostname already does this, but this also makes direct callers safe.
    if (/[^\x00-\x7F]/.test(normalized) && !normalized.includes(":")) {
        try {
            normalized = new URL(`http://${normalized}`).hostname.toLowerCase();
        } catch {
            throw new Error("Invalid internationalized hostname.");
        }
    }

    // URL.hostname returns bracketed IPv6 literals, e.g. "[2001:db8::1]".
    if (normalized.startsWith("[") && normalized.endsWith("]") &&
        normalized.includes(":")) {
        return normalized;
    }

    if (!normalized || normalized.length > 253 || normalized.includes("/") ||
        normalized.includes("@") || normalized.includes(":")) {
        throw new Error("Invalid DNS hostname.");
    }

    // IP literals are not domain names and are not meaningful in this algorithm.
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(normalized)) {
        return normalized;
    }

    const labels = normalized.split(".");
    if (labels.some((label) => !label || label.length > 63)) {
        throw new Error("Invalid DNS hostname labels.");
    }

    return normalized;
}

export function toUnicodeHostname(hostname) {
    return decodePunycodeDomain(normalizeHostname(hostname));
}

export function getSkeleton(hostname) {
    const normalized = normalizeHostname(hostname);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(normalized)) return normalized;

    const unicodeHostname = decodePunycodeDomain(normalized);
    return skeleton(unicodeHostname.normalize("NFD").toLowerCase());
}
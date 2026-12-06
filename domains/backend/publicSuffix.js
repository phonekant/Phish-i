import { PUBLIC_SUFFIX_RULES } from "../data/public-suffix-list.js";

/* Return the effective top-level domain plus one label, using PSL rules. */
export function getRegistrableDomain(hostname) {
    const labels = hostname.split(".");
    if (labels.length < 2) return null;

    let suffixLength = 1; // PSL's implicit default rule is "*".
    let exceptionLength = 0;

    for (let start = 0; start < labels.length; start++) {
        const candidateRule = labels.slice(start).join(".");
        const candidateLength = labels.length - start;

        if (PUBLIC_SUFFIX_RULES.has(`!${candidateRule}`)) {
            exceptionLength = Math.max(exceptionLength, candidateLength - 1);
        }
        if (PUBLIC_SUFFIX_RULES.has(candidateRule)) {
            suffixLength = Math.max(suffixLength, candidateLength);
        }
        if (start + 1 < labels.length &&
            PUBLIC_SUFFIX_RULES.has(`*.${labels.slice(start + 1).join(".")}`)) {
            suffixLength = Math.max(suffixLength, candidateLength);
        }
    }

    if (exceptionLength > 0) suffixLength = exceptionLength;
    if (labels.length <= suffixLength) return null;

    return labels.slice(-(suffixLength + 1)).join(".");
}

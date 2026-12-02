import {
    normalizedSimilarity
} from "./similarity.js";

/*
 * Compare a visited hostname's skeleton against trusted skeletons.
 * Each index value contains the original trusted hostname(s).
 */
export function findTypoMatches(
    visitedSkeleton,
    skeletonIndex,
    threshold = 0.85,
    limit = 10
) {
    const matches = [];
    if (typeof visitedSkeleton !== "string" || !visitedSkeleton) {
        throw new TypeError("visitedSkeleton must be a non-empty string.");
    }
    const visited = visitedSkeleton;

    // Narrows down the candidate skeletons to just the skeletons with the correct length so we only compare those
    const candidateSkeletons = [];
    if (skeletonIndex.byLength instanceof Map) {
        const visitedLength = Array.from(visited).length;
        for (const [length, bucket] of skeletonIndex.byLength) {
            const maximumLength = Math.max(visitedLength, length);
            const maximumEdits = Math.floor((1 - threshold) * maximumLength + 1e-12);
            if (Math.abs(visitedLength - length) <= maximumEdits) {
                for (const candidate of bucket) candidateSkeletons.push(candidate);
            }
        }
    } else {
        for (const candidate of skeletonIndex.keys()) candidateSkeletons.push(candidate);
    }

    for (const trustedSkeleton of candidateSkeletons) {
        if (trustedSkeleton === visited) continue;

        const score = normalizedSimilarity(visited, trustedSkeleton);
        if (score < threshold) continue;

        for (const trustedDomain of skeletonIndex.get(trustedSkeleton) || []) {
            matches.push({
                domain: trustedDomain,
                similarityScore: Number(score.toFixed(4))
            });
        }
    }

    matches.sort((a, b) =>
        b.similarityScore - a.similarityScore ||
        a.domain.localeCompare(b.domain)
    );

    // Deduplicate in case different skeleton paths produce the same domain.
    const seen = new Set();
    return matches.filter((match) => {
        if (seen.has(match.domain)) return false;
        seen.add(match.domain);
        return true;
    }).slice(0, limit);
}
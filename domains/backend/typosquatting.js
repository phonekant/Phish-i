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

    // Letter counts give a fast lower limit for the edit distance: one edit changes the counts by at
    // most 2 in total. A candidate that cannot reach the threshold is skipped before the slow
    // Damerau-Levenshtein step, so the result is the same but the check takes much less time.
    const visitedCounts = new Map();
    for (const char of visited) visitedCounts.set(char, (visitedCounts.get(char) || 0) + 1);
    const visitedSize = Array.from(visited).length;
    const counts = new Map();

    for (const trustedSkeleton of candidateSkeletons) {
        if (trustedSkeleton === visited) continue;

        counts.clear();
        let trustedLength = 0;
        for (const char of trustedSkeleton) {
            counts.set(char, (counts.get(char) || 0) + 1);
            trustedLength++;
        }
        let countDifference = 0;
        for (const [char, n] of counts) countDifference += Math.abs(n - (visitedCounts.get(char) || 0));
        for (const [char, n] of visitedCounts) if (!counts.has(char)) countDifference += n;
        const bestScore = 1 - countDifference / 2 / Math.max(visitedSize, trustedLength);
        if (bestScore < threshold) continue;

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
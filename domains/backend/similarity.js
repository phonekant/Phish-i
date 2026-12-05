/*
 * Normalized unrestricted Damerau-Levenshtein similarity.
 * A score of 1 means identical; 0 means maximally different.
 */

export function damerauLevenshteinDistance(left, right) {
    if (typeof left !== "string" || typeof right !== "string") {
        throw new TypeError("Similarity inputs must be strings.");
    }

    const a = Array.from(left);
    const b = Array.from(right);
    const n = a.length;
    const m = b.length;

    if (n === 0) return m;
    if (m === 0) return n;

    const maxDistance = n + m;
    const matrix = Array.from({ length: n + 2 }, () =>
        new Array(m + 2).fill(0)
    );

    matrix[0][0] = maxDistance;
    for (let i = 0; i <= n; i++) {
        matrix[i + 1][0] = maxDistance;
        matrix[i + 1][1] = i;
    }
    for (let j = 0; j <= m; j++) {
        matrix[0][j + 1] = maxDistance;
        matrix[1][j + 1] = j;
    }

    const lastSeen = new Map();

    for (let i = 1; i <= n; i++) {
        let lastMatchColumn = 0;

        for (let j = 1; j <= m; j++) {
            const i1 = lastSeen.get(b[j - 1]) || 0;
            const j1 = lastMatchColumn;
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            if (cost === 0) lastMatchColumn = j;

            matrix[i + 1][j + 1] = Math.min(
                matrix[i][j] + cost,                         // substitution
                matrix[i + 1][j] + 1,                        // insertion
                matrix[i][j + 1] + 1,                        // deletion
                matrix[i1][j1] + (i - i1 - 1) + 1 + (j - j1 - 1) // transposition
            );
        }

        lastSeen.set(a[i - 1], i);
    }

    return matrix[n + 1][m + 1];
}

export function normalizedSimilarity(left, right) {
    const a = Array.from(left);
    const b = Array.from(right);
    const denominator = Math.max(a.length, b.length);

    if (denominator === 0) return 1;

    return Math.max(
        0,
        1 - damerauLevenshteinDistance(left, right) / denominator
    );
}
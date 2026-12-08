/*
 * Converts matching evidence into a user-facing risk assessment.
 * Scores are heuristic prioritization values, not calibrated probabilities.
 */

export function scoreRisk({
    homographsquattingMatches = [],
    homographsquattingVisualLookalikeMatches = [],
    typosquattingMatches = [],
    combosquattingMatches = [],
    levelsquattingMatches = []
} = {}) {
    if (homographsquattingMatches.length > 0) {
        return {
            riskScore: 95,
            riskLevel: "very-high",
            verdict: "likely-impersonation"
        };
    }

    if (levelsquattingMatches.some((match) => match.matchType === "levelsquatting: full hostname in domain")) {
        return {
            riskScore: 80,
            riskLevel: "high",
            verdict: "possible-impersonation"
        };
    }

    if (levelsquattingMatches.length > 0) {
        return {
            riskScore: 60,
            riskLevel: "moderate",
            verdict: "possible-impersonation"
        };
    }

    if (typosquattingMatches.length > 0) {
        const bestSimilarity = typosquattingMatches[0].similarityScore;
        const score = Math.max(
            50,
            Math.min(89, Math.round(50 + ((bestSimilarity - 0.85) / 0.15) * 39))
        );

        return {
            riskScore: score,
            riskLevel: score >= 75 ? "high" : "moderate",
            verdict: "possible-impersonation"
        };
    }

    if (combosquattingMatches.length > 0) {
        const onlyLowConfidenceComboMatches = combosquattingMatches.every(
            (match) => match.brandMatchType === "visual-lookalike" || match.termMatchType === "skeleton"
        );
        return {
            riskScore: onlyLowConfidenceComboMatches ? 65 : 75,
            riskLevel: onlyLowConfidenceComboMatches ? "moderate" : "high",
            verdict: "possible-impersonation"
        };
    }

    if (homographsquattingVisualLookalikeMatches.length > 0) {
        return {
            riskScore: 65,
            riskLevel: "moderate",
            verdict: "possible-impersonation"
        };
    }

    return {
        riskScore: 0,
        riskLevel: "unknown",
        verdict: "no-match-found"
    };
}

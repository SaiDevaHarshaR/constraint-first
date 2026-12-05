export function normalizeQuality(qualityScore) {
    // TODO: Convert quality score to a 0–1 scale
    return qualityScore / 100;
}

export function normalizeCost(monthlyCost, budget) {
    // TODO: Convert cost into a 0–1 score
        return 1 - monthlyCost/budget
}

export function normalizeLatency(estimatedLatency, maxLatency) {
    return 1 - estimatedLatency / maxLatency;
}

export function calculateWeightedScore(evaluatedModel, constraints, weights) {
    // TODO 1: Normalize quality

    // TODO 2: Normalize cost

    // TODO 3: Normalize latency

    // TODO 4: Calculate and return weighted score
}
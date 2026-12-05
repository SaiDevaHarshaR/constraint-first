export function normalizeQuality(qualityScore) {
    // TODO: Convert quality score to a 0–1 scale
    return qualityScore / 100;
}

export function normalizeCost(monthlyCost, budget) {
    // TODO: Convert cost into a 0–1 score
        return 1 - monthlyCost/budget
}

export function normalizeLatency(estimatedLatency, maxLatency) {
    return 1 - maxLatency - estimatedLatency / 10;
}
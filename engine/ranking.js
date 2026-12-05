export function normalizeQuality(qualityScore) {
    // TODO: Convert quality score to a 0–1 scale
    return qualityScore / 100;
}

export function normalizeCost(monthlyCost, budget) {
    // TODO: Convert cost into a 0–1 score
        return 1 - monthlyCost/budget
}

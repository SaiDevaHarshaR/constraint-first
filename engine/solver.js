export function isWithinBudget(monthlyCost, budget) {
        return budget >= monthlyCost
}

export function meetsQuality(model, minQuality) {
        return model.quality_score >= minQuality
}
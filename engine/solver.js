export function isWithinBudget(monthlyCost, budget) {
        return budget >= monthlyCost
}

export function meetsQuality(model, minQuality) {
        return model.quality_score >= minQuality
}

export function meetsLatency(estimatedLatency, maxLatency) {
        return maxLatency >= estimatedLatency         
}

export function meetsContext(model, requiredContext) {
       return model.context_window >= requiredContext
}

export function meetsOpenWeights(model, requiresOpenWeights) {
       return model.open_weights || !requiresOpenWeights
}
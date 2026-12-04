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

export function satisfiesConstraints(model, constraints, monthlyCost, estimatedLatency) {
    const constraints = {
    budget: 20,
    minQuality: 85,
    maxLatency: 5,
    requiredContext: 100000,
    requiresOpenWeights: false
};  
    return isWithinBudget(monthlyCost, constraints.budget)
        && meetsContext(model, constraints.requiredContext) && meetsLatency(estimatedLatency, constraints.maxLatency) &&
        meetsOpenWeights(model, constraints.requiresOpenWeights) && meetsQuality(model, constraints.minQuality);
}
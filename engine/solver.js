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
    return isWithinBudget(monthlyCost, constraints.budget)
        && meetsContext(model, constraints.requiredContext) && meetsLatency(estimatedLatency, constraints.maxLatency) &&
        meetsOpenWeights(model, constraints.requiresOpenWeights) && meetsQuality(model, constraints.minQuality);
}


export function getFailedConstraints(model, constraints, monthlyCost, estimatedLatency) {
    const failed = [];
    if (!isWithinBudget(monthlyCost, constraints.budget)){
        failed.push("Budget")
        return failed;
    }
        if (!meetsContext(model, constraints.requiredContext)){
        failed.push("requiredContext")
        return failed;
    }
        if (!meetsLatency(estimatedLatency, constraints.maxLatency)){
        failed.push("maxLatency")
        return failed;
    }
        if (!meetsQuality(model, constraints.minQuality)){
        failed.push("minQuality")
        return failed;
    }
        if (!meetsOpenWeights(model, constraints.requiresOpenWeights)){
        failed.push("requiresOpenWeights")
        return failed;
    }

    // TODO: Check budget
    // TODO: Check quality
    // TODO: Check latency
    // TODO: Check context
    // TODO: Check open weights

    return failed;
}
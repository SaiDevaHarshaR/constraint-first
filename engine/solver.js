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
        
    }
        if (!meetsContext(model, constraints.requiredContext)){
        failed.push("requiredContext")
        
    }
        if (!meetsLatency(estimatedLatency, constraints.maxLatency)){
        failed.push("maxLatency")
        
    }
        if (!meetsQuality(model, constraints.minQuality)){
        failed.push("minQuality")
        
    }
        if (!meetsOpenWeights(model, constraints.requiresOpenWeights)){
        failed.push("requiresOpenWeights")
        
    }
    return failed;
}

export function getBudgetRelaxation(monthlyCost, budget) {
    if (!isWithinBudget(monthlyCost, budget))
    return monthlyCost - budget
  return 0
}

export function getQualityRelaxation(model, minQuality) {
        if (!meetsQuality(model, minQuality))
    return  minQuality - model.quality_score
  return 0
}

export function getLatencyRelaxation(estimatedLatency, maxLatency){
        if (!meetsLatency(estimatedLatency, maxLatency))
    return  estimatedLatency - maxLatency 
  return 0
}

export function getContextRelaxation(model, requiredContext){
            if (!meetsContext(model, requiredContext))
    return  requiredContext - model.context_window 
  return 0
}

export function getOpenWeightRelaxation(model, requiresOpenWeights){
            if (!meetsOpenWeights(model, requiresOpenWeights))
    return "requirement needs to be relaxed"
  return "no relaxation needed."
}
export function getRelaxations(model, constraints, monthlyCost, estimatedLatency) {
    return {
        budget: getBudgetRelaxation(monthlyCost, constraints.budget),
        quality: getQualityRelaxation(model, constraints.minQuality),
        latency: getLatencyRelaxation(estimatedLatency, constraints.maxLatency),
        context: getContextRelaxation(model, constraints.requiredContext),
        openWeights: getOpenWeightRelaxation(model, constraints.requiresOpenWeights)
    };
}


import { calculateCost, calculateLatency } from "./calculator.js";
export function evaluateModel(model, constraints, inputTokens, outputTokens, avgResponseTokens) {
    // TODO 1: Calculate monthly cost
    const calculate_cost = calculateCost(model, inputTokens, outputTokens);
    // TODO 2: Calculate estimated latency
    const calculate_latency = calculateLatency(model, avgResponseTokens);
    // TODO 3: Check whether all constraints pass
    const satisfies_constraints = satisfiesConstraints(model, constraints, monthlyCost, estimatedLatency);
    // TODO 4: Get failed constraints
    const get_failed_constraints = getFailedConstraints(model, constraints, monthlyCost, estimatedLatency);
    // TODO 5: Get required relaxations
    const get_relaxations = getRelaxations(model, constraints, monthlyCost, estimatedLatency);
    // TODO 6: Return everything as an object
    return {
        'calculate_cost': calculate_cost,
        'calculate_latency':calculate_latency,
        'satisfies_constraints':satisfies_constraints,
        'get_failed_constraints':get_failed_constraints,
        'get_relaxations':get_relaxations}
}
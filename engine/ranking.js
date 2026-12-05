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
    const normalize_quality = normalizeQuality(evaluatedModel.model.quality_score)
    // TODO 2: Normalize cost
    const normalize_cost = normalizeCost(evaluatedModel.monthlyCost, constraints.budget) 
    // TODO 3: Normalize latency
    const normalize_latency = normalizeLatency(evaluatedModel.estimatedLatency, constraints.maxLatency)
    // TODO 4: Calculate and return weighted score
    return (
        normalize_quality * weights.quality +
        normalize_cost *weights.cost +
        normalize_latency * weights.latency
    );
}

export function rankModels(qualifiedModels, constraints, weights) {
    return qualifiedModels.map(model => ({
        ...model,
        weightedScore: calculateWeightedScore(model, constraints, weights)
    })).sort((a, b) => b.weightedScore - a.weightedScore);
}

export function rankByQuality(qualifiedModels) {
    return [...qualifiedModels].sort(
        (a, b) => b.model.quality_score - a.model.quality_score
    );
}

export function rankByLatency(qualifiedModels) {
    return [...qualifiedModels].sort(
        (a, b) => a.estimatedLatency - b.estimatedLatency
    );
}

export function validateWeights(weights) {
    const values = [weights.quality, weights.cost, weights.latency];

    return values.every(w => Number.isFinite(w) && w >= 0 && w <= 1)
        && Math.abs(weights.quality + weights.cost + weights.latency - 1) < 0.000001;
}

export const DEFAULT_WEIGHTS = {
    quality: 0.4,
    cost: 0.3,
    latency: 0.3
};
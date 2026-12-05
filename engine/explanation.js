export function explainBudget(evaluatedModel, constraints) {
    const monthlyCost = evaluatedModel.monthlyCost;
    const budget = constraints.budget;
    if (monthlyCost <= budget) {
        return "Within your monthly budget.";
    } else {
        const diff = monthlyCost - budget;
        return `Exceeds your budget by $${diff.toFixed(2)}.`;
    }
}
export function explainQuality(evaluatedModel, constraints) {
    const quality_score = evaluatedModel.model.quality_score;
    const minQuality = constraints.minQuality;
    if (quality_score >= minQuality) {
        return "Good Quality lil Chigga, smoke w**d everyday";
    } else {
        const diff =  minQuality - quality_score;
    return `Falls short of your quality requirement by ${diff.toFixed(2)} points.`;
    }
}

export function explainLatency(evaluatedModel, constraints) {
    // Extract estimatedLatency and maxLatency.
    const estimated_latency = evaluatedModel.estimatedLatency;
    const max_latency = constraints.maxLatency;
    if (max_latency >= estimated_latency) {
        return "Good Latency lil Chigga, smoke w**d everyday";
    } else {
        const diff =  estimated_latency - max_latency;
    return `Exceeds your latency limit by ${diff.toFixed(2)} seconds.`;
    }
}

export function explainContext(evaluatedModel, constraints) {
    const context_window = evaluatedModel.model.context_window;
    const requiredContext = constraints.requiredContext;
    if (context_window >= requiredContext) {
        return "Good context_window lil Chigga, smoke w**d everyday";
    } else {
        const diff =  requiredContext - context_window;
    return `Exceeds your latency limit by ${diff.toFixed(2)} seconds.`;
    }
}

export function explainOpenWeights(evaluatedModel, constraints) {
    const open_weights = evaluatedModel.model.open_weights;
    const required_open_weight = constraints.requiresOpenWeights;
    if (open_weights || !required_open_weight) {
        return "Good open_weight lil Chigga, smoke w**d everyday";
    } 
        return "This model does not provide open weights.";
}

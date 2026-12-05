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
    return `Context window falls short by ${diff.toLocaleString()} tokens.`;
    }
}

import { meetsOpenWeights } from "./solver.js";

export function explainOpenWeights(evaluatedModel, constraints) {
    if (!constraints.requiresOpenWeights) {
        return "Open weights are not required.";
    }

    if (evaluatedModel.model.open_weights) {
        return "Meets your open-weights requirement.";
    }

    return "This model does not provide open weights.";
}

export function explainModel(evaluatedModel, constraints) {
    return [
        explainBudget(evaluatedModel, constraints),
        explainQuality(evaluatedModel, constraints),
        explainLatency(evaluatedModel, constraints),
        explainContext(evaluatedModel, constraints),
        explainOpenWeights(evaluatedModel, constraints)
    ];
}

import {
    validateConstraints,
    validateWorkload
} from "./validation.js";

import {
    validateWeights,
    rankModels,
    DEFAULT_WEIGHTS
} from "./ranking.js";

import {
    evaluateAllModels,
    getQualifiedModels
} from "./solver.js";

import { getParetoFrontier } from "./pareto.js";
import { explainModel } from "./explanation.js";

export function runCalculator(
    models,
    constraints,
    workload,
    weights = DEFAULT_WEIGHTS
) {
    // 1. Validate inputs
    const errors = [
        ...validateConstraints(constraints),
        ...validateWorkload(workload)
    ];

    if (!validateWeights(weights)) {
        errors.push("Invalid ranking weights.");
    }

    if (errors.length > 0) {
        return {
            success: false,
            errors
        };
    }

    // 2. Evaluate all models
    const evaluatedModels = evaluateAllModels(
        models,
        constraints,
        workload.inputTokens,
        workload.outputTokens,
        workload.avgResponseTokens
    );

    // 3. Generate explanations
    const explainedModels = evaluatedModels.map(model => ({
        ...model,
        explanations: explainModel(model, constraints)
    }));

    // 4. Filter qualified models
    const qualifiedModels = getQualifiedModels(explainedModels);

    // 5. Rank qualified models
    const rankedModels = rankModels(
        qualifiedModels,
        constraints,
        weights
    );

    // 6. Calculate Pareto Frontier
    const paretoFrontier = getParetoFrontier(qualifiedModels);

    // 7. Get unqualified models
    const unqualifiedModels = explainedModels.filter(
        model => !model.qualified
    );

    // 8. Return combined results
    return {
        success: true,
        evaluatedModels: explainedModels,
        qualifiedModels,
        unqualifiedModels,
        rankedModels,
        paretoFrontier
    };
}
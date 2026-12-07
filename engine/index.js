import { validateConstraints, validateWorkload } from "./validation.js";
import { validateWeights } from "./ranking.js";
import { evaluateAllModels } from "./solver.js";

export function runCalculator(models, constraints, workload, weights) {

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

    // TODO: Evaluate all models
    const evaluatedModels = evaluateAllModels(
    // Fill in the five arguments
    models, constraints, workload.inputTokens, workload.outputTokens, workload.avgResponseTokens
);
}
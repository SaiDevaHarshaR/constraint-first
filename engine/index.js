import { validateConstraints, validateWorkload } from "./validation.js";
import { validateWeights } from "./ranking.js";
import { evaluateAllModels } from "./solver.js";
import { getQualifiedModels } from "./solver.js";
import { rankModels } from "./ranking.js";
import { getParetoFrontier } from "./pareto.js";
import { explainModel } from "./explanation.js";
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

const qualifiedModels = getQualifiedModels(evaluatedModels);// TODO 1

const rankedModels = rankModels(qualifiedModels, constraints, weights);// TODO 2

const paretoFrontier = getParetoFrontier(qualifiedModels);// TODO 3
const explainedModels = evaluatedModels.map(model => ({
    ...model,
 explanations: explainModel(model, constraints)
}));
return {
    success: true,
    evaluatedModels: explainedModels,
    rankedModels,
    paretoFrontier
};
}

export function dominates(a, b) {
    const noWorse =
        a.model.quality_score >= b.model.quality_score &&
        a.monthlyCost <= b.monthlyCost &&
        a.estimatedLatency <= b.estimatedLatency;
    const strictlyBetter =
        a.model.quality_score > b.model.quality_score ||
        a.monthlyCost < b.monthlyCost ||
        a.estimatedLatency < b.estimatedLatency;

    return noWorse && strictlyBetter;
}

export function getParetoFrontier(evaluatedModels) {
    return evaluatedModels.filter(model => {
        return !evaluatedModels.some(other =>
            dominates(other, model)
        );
    });
}
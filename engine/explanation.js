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
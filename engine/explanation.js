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
    // Extract quality_score and minQuality.

    const monthlyCost = evaluatedModel.monthlyCost;
    const budget = constraints.budget;
    if (monthlyCost <= budget) {
        return "Within your monthly budget.";
    } else {
        const diff = monthlyCost - budget;
        return `Exceeds your budget by $${diff.toFixed(2)}.`;
    }
    // If quality meets the requirement,
    // return a success message.

    // Otherwise, explain the quality shortfall.
}
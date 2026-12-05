export function explainBudget(evaluatedModel, constraints) {
    // TODO 1: Extract monthlyCost and budget.
    const ab = evaluatedModel.monthlyCost;
    const bc = constraints.budget;
    // TODO 2: If within budget, return a success message.
    if (ab <= bc)
    return "Success";
    // TODO 3: Otherwise, return how much it exceeds the budget.
    else
        diff = bc -ab;
        return `Exceeds your budget by $${diff}`
}
export function validateConstraints(constraints) {
    const errors = [];

    if (!Number.isFinite(constraints.budget) || constraints.budget <= 0) {
        errors.push("Budget must be a positive number.");
    }

    if (!Number.isFinite(constraints.minQuality) ||
        constraints.minQuality < 0 ||
        constraints.minQuality > 100) {
        errors.push("Quality must be between 0 and 100.");
    }

    if (!Number.isFinite(constraints.maxLatency) || constraints.maxLatency <= 0) {
        errors.push("Latency must be a positive number.");
    }

    if (!Number.isInteger(constraints.requiredContext) ||
        constraints.requiredContext <= 0) {
        errors.push("Context must be a positive integer.");
    }

    if (typeof constraints.requiresOpenWeights !== "boolean") {
        errors.push("Open weights preference must be a boolean.");
    }

    return errors;
}

export function validateWorkload(workload) {
    const errors = [];

    // TODO 1: Validate inputTokens

    // TODO 2: Validate outputTokens

    // TODO 3: Validate avgResponseTokens

    return errors;
}
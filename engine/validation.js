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

    if (!Number.isInteger(workload.inputTokens) ||
        workload.inputTokens < 0) {
        errors.push("Input tokens must be a non-negative integer.");
    }

    if (!Number.isInteger(workload.outputTokens) ||
        workload.outputTokens < 0) {
        errors.push("Output tokens must be a non-negative integer.");
    }

    if (!Number.isInteger(workload.avgResponseTokens) ||
        workload.avgResponseTokens <= 0) {
        errors.push("Average response tokens must be a positive integer.");
    }

    return errors;
}
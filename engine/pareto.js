import { evaluateModel } from "./solver";

export function dominates(a, b) {
    const noWorse =
        a.model.quality_score >= b.model.quality_score &&
        a.monthlyCost <= b.monthlyCost &&
        a.estimatedLatency <= b.estimatedLatency;
    

    return noWorse && strictlyBetter;
}
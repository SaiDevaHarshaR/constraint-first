import { evaluateModel } from "./solver";

export function dominates(a, b) {
    // TODO 1: Check if A is at least as good
    // as B in quality, cost AND latency.
    evaluateModel(a.model.quality_score,a.monthlyCost, a.estimatedLatency);
    // TODO 2: Check if A is strictly better
    // than B in at least one metric.

    // TODO 3: Return true if both conditions hold.
}
import { evaluateModel } from "./solver";

export function dominates(a, b) {
    // TODO 1: Check if A is at least as good
    // as B in quality, cost AND latency.
    const ae = evaluateModel(a.model.quality_score,a.monthlyCost, a.estimatedLatency);
    const be = evaluateModel(b.model.quality_score,b.monthlyCost, b.estimatedLatency);
    // TODO 2: Check if A is strictly better
    // than B in at least one metric.
    if(ae>be){
        return ae
    }if(be>ae){
        return be
    }
        return true;
    
    // TODO 3: Return true if both conditions hold.
}
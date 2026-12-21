// engine/evidence_policy.js
export function isProductionEligible(model) {
  // model.evidence is expected to be an array of evidence records
  const quality = model.evidence?.find(e => e.axis === "quality" && e.is_decision_grade);
  const latency = model.evidence?.find(e => e.axis === "latency" && e.is_decision_grade);

  return Boolean(quality && latency);
}

export function filterEligible(candidates) {
  return candidates.filter(isProductionEligible);
}
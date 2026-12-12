/* View-state helpers: no network calls and no fabricated measurements. */
export const PRIORITY_KEYS = ['quality', 'cost', 'latency'];
export function normalizePriorities(values) {
  const total = PRIORITY_KEYS.reduce((sum, key) => sum + values[key], 0);
  return Object.fromEntries(PRIORITY_KEYS.map(key => [key, total > 0 ? values[key] / total : 0]));
}
export function isModifiedDemo(model, samples) {
  const baseline = samples.find(sample => sample.id === model.id);
  if (!model.demo || !baseline) return false;
  return ['input_price_per_million','output_price_per_million','quality_score','ttft_ms','output_tokens_per_second','context_window','open_weights'].some(key => model[key] !== baseline[key]);
}
// Prefer models requiring fewer distinct changes, not a fictitious common unit of budget and latency.
export function relaxationOptions(analysis, constraints) {
  return analysis.evaluatedModels.filter(row => !row.qualified && !row.unknownFields.length && !(row.nonRelaxableConstraints||[]).length && row.failedConstraints.length).map(row => {
    const next = {...constraints};
    const changes = [];
    if (row.relaxations.budget > 0) { next.budget = Math.ceil(row.monthlyCost * 100) / 100; changes.push({key:'budget', value:next.budget}); }
    if (row.relaxations.quality > 0) { next.minQuality = Math.floor(row.effectiveQuality??row.model.quality_score); changes.push({key:'minQuality',value:next.minQuality}); }
    const dimensionFailures=(row.qualityChecks||[]).filter(check=>check.status==='fail');
    if(dimensionFailures.length){next.qualityMinimums=structuredClone(constraints.qualityMinimums);for(const check of dimensionFailures)next.qualityMinimums[check.dimension].min=check.score;changes.push({key:'qualityMinimums',value:next.qualityMinimums});}
    if (row.relaxations.latency > 0) { next.maxLatency = Math.ceil(row.estimatedLatency * 100) / 100; changes.push({key:'maxLatency',value:next.maxLatency}); }
    if (row.relaxations.context > 0) { next.requiredContext = row.model.context_window; changes.push({key:'requiredContext',value:next.requiredContext}); }
    if (row.relaxations.openWeights) { next.requiresOpenWeights = false; changes.push({key:'requiresOpenWeights',value:false}); }
    return {row, next, changes};
  }).sort((a,b) => a.changes.length - b.changes.length || a.row.monthlyCost - b.row.monthlyCost);
}

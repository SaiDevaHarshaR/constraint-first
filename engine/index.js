/* Constraint-first arithmetic. Unknown measurements never become zeroes. */
export const DEFAULT_WEIGHTS = Object.freeze({ quality: 0.4, cost: 0.3, latency: 0.3 });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const nonnegative = value => finite(value) && value >= 0;
const positive = value => finite(value) && value > 0;
const quality = value => nonnegative(value) && value <= 100;
const context = value => Number.isSafeInteger(value) && value > 0;
const ownObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const dollars = value => '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const number = value => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function validateConstraints(constraints) {
  if (!ownObject(constraints)) return ['Provide your constraints.'];
  const errors = [];
  if (!positive(constraints.budget)) errors.push('Monthly budget must be a positive number.');
  if (!quality(constraints.minQuality)) errors.push('Minimum quality must be a number from 0 to 100.');
  if (!positive(constraints.maxLatency)) errors.push('Response limit must be a positive number of seconds.');
  if (!context(constraints.requiredContext)) errors.push('Required context must be a positive whole number of tokens.');
  if (constraints.qualityScale !== undefined && (typeof constraints.qualityScale !== 'string' || constraints.qualityScale.length > 120)) errors.push('Evaluation scale must be at most 120 characters.');
  if (typeof constraints.requiresOpenWeights !== 'boolean') errors.push('Open-weights preference must be true or false.');
  return errors;
}

export function validateWorkload(workload) {
  if (!ownObject(workload)) return ['Provide your monthly workload.'];
  const errors = [];
  if (!Number.isSafeInteger(workload.inputTokens) || workload.inputTokens < 0) errors.push('Monthly input tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.outputTokens) || workload.outputTokens < 0) errors.push('Monthly output tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.avgResponseTokens) || workload.avgResponseTokens <= 0) errors.push('Average response tokens must be a positive whole number.');
  for (const key of ['requests','extraInputPerRequest','concurrentUsers']) {
    if (workload[key] !== undefined && (!Number.isSafeInteger(workload[key]) || workload[key] < 0)) errors.push(key + ' must be a non-negative whole number.');
  }
  for (const key of ['cacheReadPct','cacheWritePct','batchPct','retryPct']) {
    if (workload[key] !== undefined && (!nonnegative(workload[key]) || workload[key] > 100)) errors.push(key + ' must be between 0 and 100.');
  }
  for (const key of ['peakQps','extraFeePerRequest']) if (workload[key] !== undefined && !nonnegative(workload[key])) errors.push(key + ' must be non-negative.');
  if ((workload.cacheReadPct || 0) + (workload.cacheWritePct || 0) > 100) errors.push('Cache read and write shares cannot exceed 100% of realtime input.');
  if ((workload.extraInputPerRequest || workload.extraFeePerRequest) && !workload.requests) errors.push('Enter monthly requests to estimate per-request overhead.');
  return errors;
}

export function validateWeights(weights) {
  return ownObject(weights)
    && [weights.quality, weights.cost, weights.latency].every(value => finite(value) && value >= 0 && value <= 1)
    && Math.abs(weights.quality + weights.cost + weights.latency - 1) <= 1e-6;
}

/** For a custom model form, require complete estimates; registry imports may use allowUnknown. */
export function validateModel(model, { allowUnknown = false } = {}) {
  if (!ownObject(model)) return ['Model must be an object.'];
  const errors = [];
  if (typeof model.id !== 'string' || !model.id.trim()) errors.push('Model ID is required.');
  if (typeof model.name !== 'string' || !model.name.trim()) errors.push('Model name is required.');
  const checks = [
    ['input_price_per_million', nonnegative, 'Input price must be a non-negative number.'],
    ['output_price_per_million', nonnegative, 'Output price must be a non-negative number.'],
    ['quality_score', quality, 'Quality score must be a number from 0 to 100.'],
    ['ttft_ms', nonnegative, 'Time to first token must be a non-negative number of milliseconds.'],
    ['output_tokens_per_second', positive, 'Output speed must be a positive number of tokens per second.'],
    ['context_window', context, 'Context window must be a positive whole number of tokens.'],
    ['open_weights', value => typeof value === 'boolean', 'Open weights must be true or false.']
  ];
  for (const [key, valid, message] of checks) {
    if (allowUnknown && (model[key] === null || model[key] === undefined)) continue;
    if (!valid(model[key])) errors.push(message);
  }
  for (const key of ['cached_read_price_per_million','cached_write_price_per_million','batch_input_price_per_million','batch_output_price_per_million','request_price_usd']) if (model[key] != null && !nonnegative(model[key])) errors.push(key + ' must be non-negative.');
  return errors;
}

// All shares describe billed token volume, not cache-hit probability per request.
export const COST_DEFAULTS = Object.freeze({requests:0, extraInputPerRequest:0, cacheReadPct:0, cacheWritePct:0, batchPct:0, retryPct:0, extraFeePerRequest:0, peakQps:0, concurrentUsers:0});
export function costBreakdown(model, workload) {
  const w = {...COST_DEFAULTS, ...workload};
  const attempts = 1 + w.retryPct / 100;
  const input = (w.inputTokens + w.requests*w.extraInputPerRequest)*attempts;
  const output = w.outputTokens*attempts;
  const batch = w.batchPct/100, read = w.cacheReadPct/100, write = w.cacheWritePct/100;
  const missing = [], components = {};
  const bill = (key, tokens, price, divisor=1e6) => {
    if (tokens===0) { components[key]=0; return; }
    if (!nonnegative(price)) { missing.push(key); return; }
    const amount = tokens/divisor*price;
    if (!nonnegative(amount)) missing.push(key); else components[key]=amount;
  };
  // Cache assumptions apply only to realtime input. Batch cache discounts are not assumed.
  bill('realtime input', input*(1-batch)*Math.max(0,1-read-write), model.input_price_per_million);
  bill('cached input read', input*(1-batch)*read, model.cached_read_price_per_million);
  bill('cached input write', input*(1-batch)*write, model.cached_write_price_per_million);
  bill('realtime output', output*(1-batch), model.output_price_per_million);
  bill('batch input', input*batch, model.batch_input_price_per_million);
  bill('batch output', output*batch, model.batch_output_price_per_million);
  if (model.request_price_usd > 0 && !w.requests) missing.push('monthly requests (provider request fee)');
  if (model.request_price_usd > 0 && batch > 0) missing.push('batch request fee (not modeled)');
  bill('listed request fees', w.requests*attempts, nonnegative(model.request_price_usd) ? model.request_price_usd : 0, 1);
  bill('additional fees', w.requests*attempts, w.extraFeePerRequest, 1);
  const total = Object.values(components).reduce((a,b)=>a+b,0);
  return {total: missing.length || !finite(total) ? null : total, components, missing, billedInput:input, billedOutput:output};
}
export function calculateCost(model, inputTokens, outputTokens, assumptions={}) {
  // Preserve unknown baseline price semantics, even with zero volume.
  if (!nonnegative(model.input_price_per_million) || !nonnegative(model.output_price_per_million)) return null;
  return costBreakdown(model, {...assumptions,inputTokens,outputTokens}).total;
}
export function sensitivityCosts(model, workload, factors=[.8,1,1.2]) {
  return factors.map(factor=>({factor, cost:calculateCost(model,Math.round(workload.inputTokens*factor),Math.round(workload.outputTokens*factor),{...workload,requests:Math.round((workload.requests||0)*factor)})}));
}
export function calculateLatency(model, outputTokens) {
  if (!nonnegative(model.ttft_ms) || !positive(model.output_tokens_per_second)) return null;
  const result = model.ttft_ms / 1000 + outputTokens / model.output_tokens_per_second;
  return finite(result) ? result : null;
}

export function dominates(a, b) {
  return a.monthlyCost !== null && b.monthlyCost !== null
    && a.estimatedLatency !== null && b.estimatedLatency !== null
    && quality(a.model.quality_score) && quality(b.model.quality_score)
    && a.monthlyCost <= b.monthlyCost
    && a.estimatedLatency <= b.estimatedLatency
    && a.model.quality_score >= b.model.quality_score
    && (a.monthlyCost < b.monthlyCost || a.estimatedLatency < b.estimatedLatency || a.model.quality_score > b.model.quality_score);
}

export function getParetoFrontier(models) {
  return models.filter(candidate => !models.some(other => dominates(other, candidate)));
}

export function calculateWeightedScore(row, constraints, weights = DEFAULT_WEIGHTS) {
  if (!row.qualified) return null;
  return row.model.quality_score / 100 * weights.quality
    + (1 - row.monthlyCost / constraints.budget) * weights.cost
    + (1 - row.estimatedLatency / constraints.maxLatency) * weights.latency;
}

export function evaluateModel(model, constraints, inputTokens, outputTokens, avgResponseTokens, assumptions={}) {
  const breakdown = costBreakdown(model,{...assumptions,inputTokens,outputTokens});
  const monthlyCost = nonnegative(model.input_price_per_million) && nonnegative(model.output_price_per_million) ? breakdown.total : null;
  const estimatedLatency = calculateLatency(model, avgResponseTokens);
  const unknownFields = [];
  const failedConstraints = [];
  const explanations = [];
  if (!nonnegative(model.input_price_per_million)) unknownFields.push('input_price_per_million');
  if (!nonnegative(model.output_price_per_million)) unknownFields.push('output_price_per_million');
  if (!quality(model.quality_score)) unknownFields.push('quality_score');
  if (constraints.qualityScale && model.quality_evidence?.scale !== constraints.qualityScale) unknownFields.push('quality_scale');
  if (!nonnegative(model.ttft_ms)) unknownFields.push('ttft_ms');
  if (!positive(model.output_tokens_per_second)) unknownFields.push('output_tokens_per_second');
  if (!context(model.context_window)) unknownFields.push('context_window');
  if (constraints.requiresOpenWeights && typeof model.open_weights !== 'boolean') unknownFields.push('open_weights');
  if (monthlyCost === null && nonnegative(model.input_price_per_million) && nonnegative(model.output_price_per_million)) unknownFields.push('monthlyCost');
  if (estimatedLatency === null && nonnegative(model.ttft_ms) && positive(model.output_tokens_per_second)) unknownFields.push('estimatedLatency');

  if (monthlyCost === null) explanations.push('Monthly cost is unknown: ' + (breakdown.missing.length ? breakdown.missing.join(', ') : 'add valid input and output prices') + '.');
  else if (monthlyCost > constraints.budget) {
    failedConstraints.push('Budget');
    explanations.push(`Exceeds your monthly budget by ${dollars(monthlyCost - constraints.budget)}.`);
  } else explanations.push(`${dollars(constraints.budget - monthlyCost)} remains in your monthly budget.`);

  if (unknownFields.includes('quality_scale')) explanations.push('Quality evidence does not match the requested evaluation scale.');
  if (unknownFields.includes('quality_scale')) { /* Not comparable; never report a quality pass. */ }
  else if (!quality(model.quality_score)) explanations.push('Quality is unknown: add a score on the same 0–100 evaluation scale.');
  else if (model.quality_score < constraints.minQuality) {
    failedConstraints.push('minQuality');
    explanations.push(`Falls short of minimum quality by ${number(constraints.minQuality - model.quality_score)} points.`);
  } else explanations.push('Meets your minimum quality requirement.');

  if (estimatedLatency === null) explanations.push('Response latency is unknown: add time to first token and generation speed.');
  else if (estimatedLatency > constraints.maxLatency) {
    failedConstraints.push('maxLatency');
    explanations.push(`Exceeds your response limit by ${number(estimatedLatency - constraints.maxLatency)} seconds.`);
  } else explanations.push('Meets your estimated response-time limit.');

  if (!context(model.context_window)) explanations.push('Context window is unknown.');
  else if (model.context_window < constraints.requiredContext) {
    failedConstraints.push('requiredContext');
    explanations.push(`Context window is ${number(constraints.requiredContext - model.context_window)} tokens below your requirement.`);
  } else explanations.push('Meets your required context window.');

  if (constraints.requiresOpenWeights) {
    if (model.open_weights === false) {
      failedConstraints.push('requiresOpenWeights');
      explanations.push('Open weights are required, but this model is listed as closed.');
    } else if (model.open_weights === true) explanations.push('Meets your open-weights requirement.');
    else explanations.push('Open-weights status is unknown.');
  } else explanations.push('Open weights are optional for this scenario.');

  return {
    model, monthlyCost, estimatedLatency, costBreakdown:breakdown,
    qualified: failedConstraints.length === 0 && unknownFields.length === 0,
    failedConstraints, unknownFields, explanations, weightedScore: null,
    relaxations: {
      budget: monthlyCost === null ? null : Math.max(0, monthlyCost - constraints.budget),
      quality: quality(model.quality_score) && !unknownFields.includes('quality_scale') ? Math.max(0, constraints.minQuality - model.quality_score) : null,
      latency: estimatedLatency === null ? null : Math.max(0, estimatedLatency - constraints.maxLatency),
      context: context(model.context_window) ? Math.max(0, constraints.requiredContext - model.context_window) : null,
      openWeights: constraints.requiresOpenWeights && model.open_weights === false
    }
  };
}

export function runCalculator(models, constraints, workload, weights = DEFAULT_WEIGHTS) {
  const errors = [...validateConstraints(constraints), ...validateWorkload(workload)];
  if (!validateWeights(weights)) errors.push('Ranking weights must be numbers from 0 to 1 and add up to 1.');
  if (!Array.isArray(models)) errors.push('Model data must be a list.');
  else {
    const ids = new Set();
    for (const model of models) {
      if (!ownObject(model) || typeof model.id !== 'string' || !model.id.trim()) {
        errors.push('Every model needs a unique non-empty ID.');
        break;
      }
      if (ids.has(model.id)) { errors.push(`Duplicate model ID: ${model.id}.`); break; }
      ids.add(model.id);
    }
  }
  if (errors.length) return { success: false, errors };
  // Do not rank incompatible benchmark scales against one another without a chosen scale.
  const scoredReal = models.filter(m=>!m.demo && quality(m.quality_score));
  const scales = new Set(scoredReal.map(m=>m.quality_evidence?.scale || ''));
  const scaleConflict = !constraints.qualityScale && scoredReal.length > 1 && (scales.size > 1 || scales.has(''));
  const effectiveConstraints = scaleConflict ? {...constraints, qualityScale: '__select_a_common_evaluation_scale__'} : constraints;
  const evaluatedModels = models.map(model => {
    const row = evaluateModel(model, effectiveConstraints, workload.inputTokens, workload.outputTokens, workload.avgResponseTokens, workload);
    row.weightedScore = calculateWeightedScore(row, constraints, weights);
    return row;
  });
  const qualifiedModels = evaluatedModels.filter(row => row.qualified);
  // Preserve input order for exact ties, matching the backend decision brief.
  const rankedModels = [...qualifiedModels].sort((a, b) => b.weightedScore - a.weightedScore);
  return {
    success: true, errors: [], scaleConflict, evaluatedModels, qualifiedModels, rankedModels,
    unqualifiedModels: evaluatedModels.filter(row => !row.qualified),
    unknownModels: evaluatedModels.filter(row => row.unknownFields.length),
    paretoFrontier: getParetoFrontier(qualifiedModels)
  };
}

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
  if (typeof constraints.requiresOpenWeights !== 'boolean') errors.push('Open-weights preference must be true or false.');
  return errors;
}

export function validateWorkload(workload) {
  if (!ownObject(workload)) return ['Provide your monthly workload.'];
  const errors = [];
  if (!Number.isSafeInteger(workload.inputTokens) || workload.inputTokens < 0) errors.push('Monthly input tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.outputTokens) || workload.outputTokens < 0) errors.push('Monthly output tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.avgResponseTokens) || workload.avgResponseTokens <= 0) errors.push('Average response tokens must be a positive whole number.');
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
  return errors;
}

export function calculateCost(model, inputTokens, outputTokens) {
  if (!nonnegative(model.input_price_per_million) || !nonnegative(model.output_price_per_million)) return null;
  const result = inputTokens / 1e6 * model.input_price_per_million + outputTokens / 1e6 * model.output_price_per_million;
  return finite(result) ? result : null;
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

export function evaluateModel(model, constraints, inputTokens, outputTokens, avgResponseTokens) {
  const monthlyCost = calculateCost(model, inputTokens, outputTokens);
  const estimatedLatency = calculateLatency(model, avgResponseTokens);
  const unknownFields = [];
  const failedConstraints = [];
  const explanations = [];
  if (!nonnegative(model.input_price_per_million)) unknownFields.push('input_price_per_million');
  if (!nonnegative(model.output_price_per_million)) unknownFields.push('output_price_per_million');
  if (!quality(model.quality_score)) unknownFields.push('quality_score');
  if (!nonnegative(model.ttft_ms)) unknownFields.push('ttft_ms');
  if (!positive(model.output_tokens_per_second)) unknownFields.push('output_tokens_per_second');
  if (!context(model.context_window)) unknownFields.push('context_window');
  if (constraints.requiresOpenWeights && typeof model.open_weights !== 'boolean') unknownFields.push('open_weights');
  if (monthlyCost === null && nonnegative(model.input_price_per_million) && nonnegative(model.output_price_per_million)) unknownFields.push('monthlyCost');
  if (estimatedLatency === null && nonnegative(model.ttft_ms) && positive(model.output_tokens_per_second)) unknownFields.push('estimatedLatency');

  if (monthlyCost === null) explanations.push('Monthly cost is unknown: add valid input and output prices.');
  else if (monthlyCost > constraints.budget) {
    failedConstraints.push('Budget');
    explanations.push(`Exceeds your monthly budget by ${dollars(monthlyCost - constraints.budget)}.`);
  } else explanations.push(`${dollars(constraints.budget - monthlyCost)} remains in your monthly budget.`);

  if (!quality(model.quality_score)) explanations.push('Quality is unknown: add a score on the same 0–100 evaluation scale.');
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
    model, monthlyCost, estimatedLatency,
    qualified: failedConstraints.length === 0 && unknownFields.length === 0,
    failedConstraints, unknownFields, explanations, weightedScore: null,
    relaxations: {
      budget: monthlyCost === null ? null : Math.max(0, monthlyCost - constraints.budget),
      quality: quality(model.quality_score) ? Math.max(0, constraints.minQuality - model.quality_score) : null,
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
  const evaluatedModels = models.map(model => {
    const row = evaluateModel(model, constraints, workload.inputTokens, workload.outputTokens, workload.avgResponseTokens);
    row.weightedScore = calculateWeightedScore(row, constraints, weights);
    return row;
  });
  const qualifiedModels = evaluatedModels.filter(row => row.qualified);
  // Preserve input order for exact ties, matching the backend decision brief.
  const rankedModels = [...qualifiedModels].sort((a, b) => b.weightedScore - a.weightedScore);
  return {
    success: true, errors: [], evaluatedModels, qualifiedModels, rankedModels,
    unqualifiedModels: evaluatedModels.filter(row => !row.qualified),
    unknownModels: evaluatedModels.filter(row => row.unknownFields.length),
    paretoFrontier: getParetoFrontier(qualifiedModels)
  };
}

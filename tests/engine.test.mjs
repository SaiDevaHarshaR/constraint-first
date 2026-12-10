import test from 'node:test';
import assert from 'node:assert/strict';
import { runCalculator, validateModel, dominates } from '../engine/index.js';
import { SAMPLE_MODELS, DEFAULT_CONSTRAINTS as C, DEFAULT_WORKLOAD as W } from '../data/models.js';

test('Sample arithmetic matches the visible scenario and Atlas ranks first', () => {
  const r = runCalculator(SAMPLE_MODELS, C, W);
  assert.equal(r.success, true);
  assert.deepEqual(r.evaluatedModels.map(x => x.monthlyCost), [45, 28, 62, 88]);
  assert.deepEqual(r.evaluatedModels.map(x => Number(x.estimatedLatency.toFixed(2))), [4.1, 4.8, 5, 3.9]);
  assert.equal(r.rankedModels[0].model.name, 'Atlas');
  assert.deepEqual(r.paretoFrontier.map(x => x.model.name), ['Atlas', 'Nova', 'Sage']);
});
test('Hard constraints filter before ranking and return exact relaxations', () => {
  const r = runCalculator(SAMPLE_MODELS, { ...C, budget: 30 }, W);
  assert.deepEqual(r.rankedModels.map(x => x.model.name), ['Nova']);
  const atlas = r.unqualifiedModels.find(x => x.model.name === 'Atlas');
  assert.equal(atlas.relaxations.budget, 15);
  assert.deepEqual(atlas.failedConstraints, ['Budget']);
});
test('Unknown registry measurements stay unknown and cannot win', () => {
  const m = { ...SAMPLE_MODELS[0], quality_score: null, ttft_ms: null, input_price_per_million: null };
  const r = runCalculator([m], C, W);
  assert.equal(r.unknownModels.length, 1);
  assert.equal(r.evaluatedModels[0].monthlyCost, null);
  assert.equal(r.evaluatedModels[0].estimatedLatency, null);
  assert.equal(r.rankedModels.length, 0);
  assert.equal(r.paretoFrontier.length, 0);
});
test('Open-weights unknown is allowed only when the preference is optional', () => {
  const m = { ...SAMPLE_MODELS[0], open_weights: null };
  assert.equal(runCalculator([m], C, W).qualifiedModels.length, 1);
  assert.deepEqual(runCalculator([m], { ...C, requiresOpenWeights: true }, W).unknownModels[0].unknownFields, ['open_weights']);
});
test('Zero prices are valid while zero generation speed is unknown', () => {
  const m = { ...SAMPLE_MODELS[0], input_price_per_million: 0, output_price_per_million: 0 };
  assert.equal(runCalculator([m], C, W).rankedModels[0].monthlyCost, 0);
  m.output_tokens_per_second = 0;
  assert.equal(runCalculator([m], C, W).unknownModels[0].estimatedLatency, null);
});
test('Equality at a hard limit is accepted and equal models do not dominate', () => {
  const r = runCalculator([SAMPLE_MODELS[0]], { ...C, budget: 45, minQuality: 92, maxLatency: 4.1, requiredContext: 128000 }, W);
  assert.equal(r.qualifiedModels.length, 1);
  assert.equal(dominates(r.qualifiedModels[0], r.qualifiedModels[0]), false);
});
test('Invalid constraints, invalid weights and duplicate identities are rejected', () => {
  for (const budget of [0, -1, null, NaN, Infinity, '100']) assert.equal(runCalculator(SAMPLE_MODELS, { ...C, budget }, W).success, false);
  assert.equal(runCalculator(SAMPLE_MODELS, C, W, { quality: 1, cost: 1, latency: 1 }).success, false);
  assert.equal(runCalculator([SAMPLE_MODELS[0], SAMPLE_MODELS[0]], C, W).success, false);
  assert.equal(runCalculator(SAMPLE_MODELS, C, { ...W, avgResponseTokens: 0 }).success, false);
});
test('Incomplete model imports are permitted only by explicit form validation mode', () => {
  const m = { id: 'registry/example', name: 'Example', input_price_per_million: 0, output_price_per_million: 0 };
  assert.ok(validateModel(m).length > 0);
  assert.deepEqual(validateModel(m, { allowUnknown: true }), []);
  assert.ok(validateModel({ ...SAMPLE_MODELS[0], quality_score: 101 }).length > 0);
});
test('Empty catalog is a valid empty result and models are never mutated', () => {
  assert.deepEqual(runCalculator([], C, W).rankedModels, []);
  const models = structuredClone(SAMPLE_MODELS);
  const before = JSON.stringify(models);
  runCalculator(models, C, W);
  assert.equal(JSON.stringify(models), before);
});

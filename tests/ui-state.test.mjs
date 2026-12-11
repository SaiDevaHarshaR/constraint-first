import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePriorities, isModifiedDemo, relaxationOptions } from '../engine/ui-state.js';
import { runCalculator, validateWeights } from '../engine/index.js';
import { SAMPLE_MODELS, DEFAULT_CONSTRAINTS as C, DEFAULT_WORKLOAD as W } from '../data/models.js';
test('Budget edit from 100 to 40 disqualifies Atlas and ranks Nova at $28',()=>{
  const r=runCalculator(SAMPLE_MODELS,{...C,budget:40},W);
  assert.equal(r.rankedModels[0].model.name,'Nova');assert.equal(r.rankedModels[0].monthlyCost,28);
  assert.equal(r.evaluatedModels[0].qualified,false);assert.equal(r.evaluatedModels[0].relaxations.budget,5);
});
test('No-match suggestions qualify their stated candidate only when explicitly applied',()=>{
  const c={...C,budget:5,minQuality:96,maxLatency:1,requiredContext:200000,requiresOpenWeights:true};
  const r=runCalculator(SAMPLE_MODELS,c,W);assert.equal(r.rankedModels.length,0);
  const options=relaxationOptions(r,c);assert.ok(options.length>0);assert.equal(c.budget,5);
  for(const option of options) assert.ok(runCalculator([option.row.model],option.next,W).rankedModels.length===1);
});
test('Missing evidence cannot be solved by relaxing known hard limits',()=>{
  const r=runCalculator([{...SAMPLE_MODELS[0],quality_score:null}],{...C,budget:1},W);
  assert.deepEqual(relaxationOptions(r,C),[]);
});
test('Relative priorities normalize and zero totals remain invalid',()=>{
  assert.deepEqual(normalizePriorities({quality:80,cost:10,latency:10}),{quality:.8,cost:.1,latency:.1});
  assert.ok(validateWeights(normalizePriorities({quality:80,cost:20,latency:30})));
  assert.equal(validateWeights(normalizePriorities({quality:0,cost:0,latency:0})),false);
});
test('Demo edit badges reflect actual metric differences and disappear when restored',()=>{
  const original=SAMPLE_MODELS[0];assert.equal(isModifiedDemo(original,SAMPLE_MODELS),false);
  assert.equal(isModifiedDemo({...original,quality_score:95},SAMPLE_MODELS),true);
  assert.equal(isModifiedDemo({...original,open_weights:true},SAMPLE_MODELS),true);
  assert.equal(isModifiedDemo({...original,demo:false,quality_score:95},SAMPLE_MODELS),false);
});

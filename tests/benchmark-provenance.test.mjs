import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmarkGradingMethod} from '../assets/benchmark-provenance.js';

const row={model:'fixture/model',total:2,completed:2,exact_cases:0};
const run=methods=>({cases:methods.map(method=>({results:[{requested_model:row.model,success:true,evaluation_status:'completed',evaluation:{method}}]}))});
test('Benchmark handoff distinguishes human, exact, imported and mixed grading without inventing a judge',()=>{
  const human=benchmarkGradingMethod(row,run(['human','human']));assert.equal(human.kind,'human');assert.equal(human.label,'human review');assert.deepEqual(human.judges,[]);assert.equal(human.exactOnly,false);
  assert.equal(benchmarkGradingMethod({...row,exact_cases:2},run(['exact','exact'])).kind,'exact_match');
  assert.equal(benchmarkGradingMethod(row,run(['human','judge'])).kind,'golden_set');
  const imported=benchmarkGradingMethod(row,run(['imported_score','imported_score']));assert.equal(imported.kind,'user_estimate');assert.equal(imported.type,'imported');
  assert.equal(benchmarkGradingMethod({...row,exact_cases:2},{...run(['exact','exact']),import_adapter:'external-eval'}).exactOnly,false);
  assert.equal(benchmarkGradingMethod({...row,total:0,completed:0,exact_cases:0},{}).exactOnly,false);
  assert.equal(benchmarkGradingMethod(row,{}).kind,'golden_set');
  const judge=run(['judge','judge']);judge.cases[0].results[0].evaluation.judge_model='fixture/judge';assert.deepEqual(benchmarkGradingMethod(row,judge).judges,['fixture/judge']);
});

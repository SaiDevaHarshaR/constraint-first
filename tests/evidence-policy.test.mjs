import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {runCalculator,validateModel} from '../engine/index.js';
import {evaluateEvidenceReadiness,validateEvidencePolicy,evidenceDateMillis} from '../engine/evidence.js';
import {createDecision,verifyDecision,sha256,ENGINE_VERSION} from '../assets/decision-artifact.js';
import {createDecision as createV13} from '../assets/decision-artifact-v13.js';
import {createDecision as createV12} from '../assets/decision-artifact-v12.js';
if(!globalThis.crypto?.subtle)globalThis.crypto=webcrypto;
const weights={quality:.4,cost:.3,latency:.3};
const workload={inputTokens:1e6,outputTokens:1e6,avgResponseTokens:100,promptP50Tokens:50,promptP95Tokens:100,peakQps:1,concurrentUsers:2,latencyStatistic:'p95'};
const policy={mode:'strict',asOf:'2026-12-12T12:00:00Z'};
const constraints={budget:100,minQuality:80,maxLatency:2,requiredContext:1000,requiresOpenWeights:false,qualityScale:'golden-test-100',evidencePolicy:policy};
function fixture(){
  const model={id:'provider/fixed:free',name:'Actual endpoint fixture',input_price_per_million:1,output_price_per_million:2,quality_score:90,context_window:32000,open_weights:false,latency_mode:'empirical_distribution',observed_at:'2026-12-12T10:00:00Z',pricing_source_url:'https://provider.example/prices'};
  model.quality_evidence={kind:'golden_set',model_id:model.id,scale:'golden-test-100',source:'Dataset support-v2, immutable run example-run',method:'100 distinct held-out tasks, exact-match grade; sample proportion',date:'2026-12-11T11:00:00Z',n:100,ci_low:85,ci_high:95,ci_method:'Supplied score-proportion interval',confidence_level:.95};
  model.latency_profiles=[{id:'profile-1',source:'Recorded timing fixture',method:'Total wall time for each actual requested response; includes queue and network',model_id:model.id,date:'2026-12-11T11:00:00Z',measurement_kind:'end_to_end',workload_scope:{avgResponseTokens:100,promptP50Tokens:50,promptP95Tokens:100,peakQps:1,concurrentUsers:2},conditions:{target_qps:1,actual_qps:.8,concurrency_cap:2,observed_max_concurrency:2,network_included:true},response_samples:Array.from({length:100},(_,i)=>({latency_seconds:1+(i%5)/10,success:true,requested_model:model.id,effective_model:'reported-vendor-weight-version',input_tokens:50,output_tokens:100})),intervals:{p95:{low:1.2,high:1.6,confidence:.95,method:'Supplied percentile interval for these 100 samples',n:100}}}];
  return model;
}
const calculate=(m=fixture(),c=constraints,w=workload)=>runCalculator([m],c,w,weights);

test('strict assurance qualifies complete attributed evidence and reports the recorded endpoint and load',()=>{
  const a=calculate();assert.equal(a.success,true);assert.equal(a.qualifiedModels.length,1);
  const r=a.qualifiedModels[0].evidenceReadiness;assert.equal(r.ready,true);assert.equal(r.level,'measured');assert.equal(r.metrics.latency.n,100);assert.equal(r.metrics.latency.loadRecorded,true);assert.equal(r.metrics.quality[0].review.verified,false);
  assert.deepEqual(r.metrics.latency.reportedModels,['reported-vendor-weight-version']);
});
test('explore preserves arithmetic while strict evidence gaps block qualification and cannot be relaxed as a budget',()=>{
  const model=fixture();delete model.quality_evidence.date;delete model.quality_evidence.n;delete model.quality_evidence.ci_low;
  const explore=calculate(model,{...constraints,evidencePolicy:{...policy,mode:'explore'}}).evaluatedModels[0];
  assert.equal(explore.qualified,true);assert.equal(explore.evidenceReadiness.ready,false);
  const strict=calculate(model).evaluatedModels[0];assert.equal(strict.qualified,false);assert.ok(strict.nonRelaxableConstraints.includes('Evidence'));assert.ok(strict.unknownFields.includes('evidence_policy'));
  assert.ok(strict.evidenceReadiness.reasons.some(r=>r.code==='missing_observation_date'));
  assert.ok(strict.evidenceReadiness.reasons.some(r=>r.code==='insufficient_samples'));
});
test('evidence review is reproducible with explicit asOf and rejects missing/invalid dates',()=>{
  assert.equal(validateEvidencePolicy({mode:'strict'}).length,1);
  assert.equal(evidenceDateMillis('2026-02-31'),null);assert.equal(evidenceDateMillis('12/12/2026'),null);
  const before=evaluateEvidenceReadiness(fixture(),constraints,workload,policy);
  const old=Date.now;Date.now=()=>0;
  try{assert.deepEqual(evaluateEvidenceReadiness(fixture(),constraints,workload,policy),before);}finally{Date.now=old;}
  const oldModel=fixture();oldModel.quality_evidence.date='2024-01-01';assert.ok(calculate(oldModel).evaluatedModels[0].evidenceReadiness.reasons.some(r=>r.code==='stale_observation'));
  oldModel.quality_evidence.date='2027-01-01';assert.ok(calculate(oldModel).evaluatedModels[0].evidenceReadiness.reasons.some(r=>r.code==='future_observation'));
});
test('publication and import timestamps never substitute for missing quality observation date or intervals',()=>{
  const model=fixture();model.quality_evidence={kind:'public_benchmark',scale:constraints.qualityScale,source:'Publisher historical report',method:'Reported checkpoint benchmark',published_at:'2024-09-19',checked_at:'2026-12-12',endpoint_verified:true};
  const r=calculate(model).evaluatedModels[0].evidenceReadiness;
  for(const code of ['missing_observation_date','insufficient_samples','missing_valid_interval','endpoint_unmatched'])assert.ok(r.reasons.some(x=>x.code===code),code);
});
test('fictional and claimed reviewed cards cannot acquire authenticated assurance',()=>{
  const m=fixture();m.demo=true;assert.ok(calculate(m).evaluatedModels[0].evidenceReadiness.reasons.some(r=>r.code==='fictional_model'));
  m.demo=false;m.quality_evidence.kind='fictional';assert.ok(calculate(m).evaluatedModels[0].evidenceReadiness.reasons.some(r=>r.code==='fictional_evidence'));
  m.demo=false;m.quality_evidence.kind='reviewed';m.quality_evidence.reviewer='Someone';m.quality_evidence.source_verified=true;
  const r=calculate(m,{...constraints,evidencePolicy:{...policy,quality:{requireReview:true}}}).evaluatedModels[0].evidenceReadiness;
  assert.equal(r.ready,false);assert.notEqual(r.level,'reviewed');assert.deepEqual(r.metrics.quality[0].review,{claimed:true,verified:false});assert.ok(r.reasons.some(x=>x.code==='authenticated_review_required'));
});
test('quality endpoint and compatible scale are hard evidence requirements',()=>{
  const m=fixture();m.quality_evidence.model_id='provider/different';m.quality_evidence.scale='different-metric';
  const r=calculate(m).evaluatedModels[0];assert.equal(r.qualified,false);assert.ok(r.evidenceReadiness.reasons.some(x=>x.code==='endpoint_unmatched'));assert.ok(r.evidenceReadiness.reasons.some(x=>x.code==='scale_mismatch'));
});
test('quality and latency conservative bounds are used consistently for filtering and weighted scores',()=>{
  const c={...constraints,evidencePolicy:{...policy,useConservativeBounds:true}},r=calculate(fixture(),c).evaluatedModels[0];
  assert.equal(r.effectiveQuality,85);assert.equal(r.estimatedLatency,1.6);assert.deepEqual(r.pointEstimates,{quality:90,latency:1.4});
  assert.equal(r.weightedScore,.4*.85+.3*(1-3/100)+.3*(1-1.6/2));
  assert.equal(calculate(fixture(),{...c,minQuality:88}).qualifiedModels.length,0);
  assert.equal(calculate(fixture(),{...c,maxLatency:1.5}).qualifiedModels.length,0);
  const missing=fixture();delete missing.latency_profiles[0].intervals;const rr=calculate(missing,c).evaluatedModels[0];assert.equal(rr.estimatedLatency,null);assert.equal(rr.qualified,false);
});
test('extra quality dimensions each require attributable evidence and use their own lower bounds',()=>{
  const m=fixture();m.quality_dimensions={coding:{score:90,evidence:{...m.quality_evidence,scale:'code-eval',ci_low:70}}};
  const c={...constraints,qualityMinimums:{coding:{min:80,scale:'code-eval'}},evidencePolicy:{...policy,useConservativeBounds:true}};
  const row=calculate(m,c).evaluatedModels[0];assert.equal(row.qualified,false);assert.equal(row.qualityChecks[0].score,70);assert.equal(row.qualityChecks[0].gap,10);
  delete m.quality_dimensions.coding.evidence.method;
  assert.ok(calculate(m,c).evaluatedModels[0].evidenceReadiness.reasons.some(x=>x.dimension==='coding'&&x.code==='missing_method'));
});
test('scope changes and unachieved/unknown load do not inherit measured latency assurance',()=>{
  assert.equal(calculate(fixture(),constraints,{...workload,peakQps:20}).qualifiedModels.length,0);
  const m=fixture();delete m.latency_profiles[0].conditions.actual_qps;
  assert.ok(calculate(m).evaluatedModels[0].evidenceReadiness.reasons.some(x=>x.code==='load_conditions_missing'));
  const m2=fixture();m2.latency_profiles[0].response_samples[0].requested_model='provider/different';
  assert.ok(calculate(m2).evaluatedModels[0].evidenceReadiness.reasons.some(x=>x.code==='mixed_requested_endpoints'));
});
test('incompatible interval sample counts, reversed bounds and confidence levels are not usable',()=>{
  const m=fixture();m.latency_profiles[0].intervals.p95.n=99;
  assert.ok(validateModel(m,{allowUnknown:true}).some(x=>x.includes('sample count')));
  const q=fixture();q.quality_evidence.ci_low=96;q.quality_evidence.ci_high=92;
  assert.ok(calculate(q).evaluatedModels[0].evidenceReadiness.reasons.some(x=>x.code==='missing_valid_interval'));
  const q2=fixture();q2.quality_evidence.confidence_level=.8;
  assert.ok(calculate(q2).evaluatedModels[0].evidenceReadiness.reasons.some(x=>x.code==='missing_valid_interval'));
});
test('V14 artifact preserves evidence policy, raw timing intervals, conservative components and rejects a re-signed altered readiness result',async()=>{
  const artifact=await createDecision({models:[fixture()],constraints:{...constraints,evidencePolicy:{...policy,useConservativeBounds:true}},workload,weights});
  assert.equal(ENGINE_VERSION,'14.0.0');assert.equal(artifact.snapshot.engine_version,'14.0.0');
  assert.equal(artifact.snapshot.inputs.constraints.evidencePolicy.asOf,policy.asOf);assert.equal(artifact.snapshot.models[0].latency_profiles[0].intervals.p95.n,100);
  assert.equal((await verifyDecision(artifact)).analysis.qualifiedModels[0].effectiveQuality,85);
  const changed=structuredClone(artifact);changed.snapshot.result.candidates[0].evidence_readiness.ready=false;changed.sha256=await sha256(changed.snapshot);
  await assert.rejects(()=>verifyDecision(changed),/reproduce/);
});
test('both frozen V12 and V13 decisions reproduce in V14 with their original engines and hashes',async()=>{
  const m={id:'legacy',name:'Legacy evidence',input_price_per_million:1,output_price_per_million:2,quality_score:90,quality_evidence:{scale:'legacy'},ttft_ms:100,output_tokens_per_second:100,context_window:32000,open_weights:false};
  const c={budget:100,minQuality:80,maxLatency:5,requiredContext:1000,requiresOpenWeights:false},w={inputTokens:1e6,outputTokens:1e6,avgResponseTokens:100};
  for(const create of [createV12,createV13]){const a=await create({models:[m],constraints:c,workload:w,weights}),v=await verifyDecision(a);assert.equal(v.sha256,a.sha256);assert.equal(v.snapshot.engine_version,a.snapshot.engine_version);assert.equal(v.analysis.rankedModels[0].model.id,m.id);}
});

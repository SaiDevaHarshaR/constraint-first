import test from 'node:test';
import assert from 'node:assert/strict';
import {createDecision,verifyDecision,canonicalJSON,sha256,encodeDecision,decodeDecision,snapshotModel,decisionMarkdown} from '../assets/decision-artifact.js';
import {runCalculator} from '../engine/index.js';
import {SAMPLE_MODELS,DEFAULT_CONSTRAINTS as C,DEFAULT_WORKLOAD as W} from '../data/models.js';
const weights={quality:.4,cost:.3,latency:.3};
const make=extra=>createDecision({models:SAMPLE_MODELS,constraints:C,workload:W,weights,priorities:{quality:40,cost:30,latency:30},title:'Decision / परीक्षण / 测试 🛰',...extra});
const resign=async envelope=>({...envelope,sha256:await sha256(envelope.snapshot)});

test('Canonical hash ignores object insertion order but preserves array order',async()=>{
 const a={z:3,a:{y:'yes',x:[1,2]},optional:undefined},b={a:{x:[1,2],y:'yes'},z:3};
 assert.equal(canonicalJSON(a),canonicalJSON(b));assert.equal(await sha256(a),await sha256(b));
 assert.notEqual(await sha256([1,2]),await sha256([2,1]));
 assert.equal(await sha256('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 for(const value of [NaN,Infinity,()=>{},JSON.parse('{"__proto__":{}}')])assert.throws(()=>canonicalJSON(value));
 const cyclic={};cyclic.self=cyclic;assert.throws(()=>canonicalJSON(cyclic),/deep/);
});
test('Decision snapshot reproduces exact candidate outcomes with original order and evidence',async()=>{
 const artifact=await make();const verified=await verifyDecision(artifact);const expected=runCalculator(SAMPLE_MODELS,C,W,weights);
 assert.equal(verified.analysis.rankedModels[0].model.id,expected.rankedModels[0].model.id);
 assert.deepEqual(verified.analysis.evaluatedModels.map(r=>[r.model.id,r.monthlyCost,r.estimatedLatency,r.weightedScore]),expected.evaluatedModels.map(r=>[r.model.id,r.monthlyCost,r.estimatedLatency,r.weightedScore]));
 assert.equal(artifact.snapshot.includes_fictional,true);
 assert.match(decisionMarkdown(artifact),new RegExp(artifact.sha256));
 assert.match(decisionMarkdown(artifact),/not a digital signature/i);
});
test('Compressed and uncompressed portable links round-trip Unicode without losing evidence',async()=>{
 const artifact=await make();const encoded=await encodeDecision(artifact);assert.match(encoded,/^v1\.gz\./);assert.deepEqual(await decodeDecision(encoded),artifact);
 const old=globalThis.CompressionStream;
 try{globalThis.CompressionStream=undefined;const raw=await encodeDecision(artifact);assert.match(raw,/^v1\.raw\./);assert.deepEqual(await decodeDecision(raw),artifact);}finally{globalThis.CompressionStream=old;}
});
test('Tampered bytes, incompatible engine versions and malformed links are rejected',async()=>{
 const envelope=await make(),bad=structuredClone(envelope);bad.snapshot.inputs.constraints.budget=10;
 await assert.rejects(verifyDecision(bad),/Integrity/);
 const old=structuredClone(envelope);old.snapshot.engine_version='0.0.0';await assert.rejects(verifyDecision(await resign(old)),/requires engine/);
 for(const value of ['v2.raw.abc','v1.raw.!@','v1.gzip.aaaa','v1.raw.e30.extra','x'.repeat(24001)])await assert.rejects(decodeDecision(value));
});
test('Re-signed altered recorded metrics, reasons, components, duplicates and ordering do not reproduce',async()=>{
 const original=await make();
 const mutations=[
  e=>{e.snapshot.result.candidates[0].quality=1;},
  e=>{e.snapshot.result.candidates[0].failed_constraints=['Budget'];},
  e=>{e.snapshot.result.candidates[0].unknown_fields=['quality_score'];},
  e=>{e.snapshot.result.candidates[0].score_breakdown.components[0].contribution=999;},
  e=>{e.snapshot.result.candidates[0].cost_breakdown.components['realtime input']=999;},
  e=>{e.snapshot.result.candidates.push({...e.snapshot.result.candidates[0]});},
  e=>{e.snapshot.result.candidates.reverse();}
 ];
 for(const mutate of mutations){const changed=structuredClone(original);mutate(changed);await assert.rejects(verifyDecision(await resign(changed)),/reproduc|differs|incomplete|candidate|result/i);}
});
test('Unknown and nested credential fields do not leak into snapshot inputs or model metadata',async()=>{
 const canary='SECRET-CANARY-DO-NOT-EXPORT',model=structuredClone(SAMPLE_MODELS[0]);
 model.api_key=canary;model.session={token:canary};model.quality_evidence.api_key=canary;model.quality_dimensions={coding:{score:80,api_key:canary,evidence:{scale:'internal',source:'manual',access_token:canary}}};
 model.latency_evidence.authorization=canary;model.catalog_metadata={max_completion_tokens:1000,api_key:canary};model.governance={license:'MIT',password:canary};
 const artifact=await make({models:[model],constraints:{...C,password:canary},workload:{...W,api_key:canary},weights:{...weights,token:canary},priorities:{quality:40,cost:30,latency:30,secret:canary}});
 assert.equal(JSON.stringify(artifact).includes(canary),false);
 assert.equal(artifact.snapshot.models[0].quality_dimensions.coding.score,80);
});
test('Snapshots retain dimensional, cost-interval, model-version and latency evidence used by diagnostics',async()=>{
 const model={...SAMPLE_MODELS[0],model_card_version:'card-v3',cost_evidence:{ci_low:40,ci_high:50,method:'specified planning interval'},latency_evidence:{throughput_kind:'decode',response_ci_low:4,response_ci_high:4.2,ci_method:'bootstrap paired tasks'},quality_dimensions:{coding:{score:55,evidence:{scale:'coding-v1',source:'local golden set',ci_low:45,ci_high:65,ci_method:'bootstrap'}}},pricing_tiers:[{region:'test-region',currency:'USD',input_price_per_million:2,output_price_per_million:8}]};
 const snap=snapshotModel(model);
 assert.deepEqual(snap.cost_evidence,model.cost_evidence);assert.equal(snap.model_card_version,'card-v3');assert.equal(snap.latency_evidence.throughput_kind,'decode');assert.deepEqual(snap.pricing_tiers,model.pricing_tiers);
 const artifact=await make({models:[model],constraints:{...C,minQuality:40,qualityDimension:'coding',qualityScale:'coding-v1'}});const result=await verifyDecision(artifact);assert.equal(result.analysis.evaluatedModels[0].effectiveQuality,55);
});
test('Locked artifact is detached from mutable live inputs and original model evidence',async()=>{
 const models=structuredClone(SAMPLE_MODELS),constraints={...C},workload={...W},localWeights={...weights};
 const artifact=await make({models,constraints,workload,weights:localWeights});
 models[0].input_price_per_million=100;constraints.budget=1;workload.inputTokens=1;localWeights.cost=1;
 assert.equal(artifact.snapshot.inputs.constraints.budget,100);assert.equal(artifact.snapshot.inputs.workload.inputTokens,10000000);assert.equal(artifact.snapshot.inputs.weights.cost,.3);assert.equal(artifact.snapshot.models[0].input_price_per_million,3.5);
 await verifyDecision(artifact);
});

test('Portable decision keeps conditional pricing unknown and preserves reviewed FX/profile provenance',async()=>{
 const model={...SAMPLE_MODELS[0],raw_pricing:{prompt:'0.0000035',completion:'0.00001',overrides:[{min_prompt_tokens:200000,utc_start:30,utc_end:1630,utc_days:['monday'],prompt:'0.000007',api_key:'SECRET'}]},pricing_profiles:[{id:'my-region',currency:'INR',usd_per_currency:.012,fx_source:'User quote',fx_date:'2026-12-12',input_price_per_million:100,output_price_per_million:200,token:'SECRET'}],catalog_version:2,catalog_sha256:'source-hash',catalog_snapshot_id:'snapshot-1',last_seen:'2026-12-12'};
 const artifact=await make({models:[model]});assert.equal(artifact.snapshot.result.candidates[0].monthly_cost_usd,null);assert.equal(artifact.snapshot.models[0].raw_pricing.overrides[0].min_prompt_tokens,200000);assert.equal(artifact.snapshot.models[0].pricing_profiles[0].usd_per_currency,.012);assert.equal(JSON.stringify(artifact).includes('SECRET'),false);assert.equal(artifact.snapshot.models[0].catalog_snapshot_id,'snapshot-1');await verifyDecision(artifact);
});
test('Snapshot cannot advertise different UI priorities than its calculation weights',async()=>{
 await assert.rejects(make({priorities:{quality:100,cost:0,latency:0}}),/priorities/);
 const artifact=await make(),bad=structuredClone(artifact);bad.snapshot.inputs.priorities={quality:100,cost:0,latency:0};await assert.rejects(verifyDecision(await resign(bad)),/priorities/);
});

test('Observed end-to-end mode and frozen workload scope round-trip without parametric measurements',async()=>{
 const model={...SAMPLE_MODELS[0],ttft_ms:null,output_tokens_per_second:null,latency_mode:'observed_workload',latency_evidence:{kind:'observed_workload',mean_response_seconds:2.75,n:20,source:'benchmark-run:123',date:'2026-12-12',workload_scope:{avgResponseTokens:200,promptP50Tokens:null,promptP95Tokens:null,peakQps:0,concurrentUsers:0,api_key:'DO-NOT-SHARE'}}};
 const artifact=await make({models:[model]});assert.equal(artifact.snapshot.result.candidates[0].latency_seconds,2.75);assert.equal(artifact.snapshot.models[0].latency_mode,'observed_workload');assert.equal(artifact.snapshot.models[0].latency_evidence.workload_scope.avgResponseTokens,200);assert.equal(JSON.stringify(artifact).includes('DO-NOT-SHARE'),false);
 const restored=await decodeDecision(await encodeDecision(artifact));const checked=await verifyDecision(restored);assert.equal(checked.analysis.rankedModels[0].estimatedLatency,2.75);assert.equal(restored.snapshot.models[0].ttft_ms,null);
});

test('Observed benchmark evidence retains dataset hash, token distributions and measurement conditions',async()=>{
 const measurements={method:'backend_observed_end_to_end',mean_seconds:2.5,p50_seconds:2.4,p95_seconds:3,n:3,mean_input_tokens:300,mean_output_tokens:100,min_input_tokens:200,max_input_tokens:400,p50_input_tokens:300,p95_input_tokens:400,min_output_tokens:80,max_output_tokens:120,p50_output_tokens:100,p95_output_tokens:120,input_token_samples:3,output_token_samples:3,dataset_sha256:'dataset-hash',token_definition:'Provider-reported tokens',scope_note:'Not a production SLA',samples:[2,2.5,3],conditions:{network_included:true,max_parallel_candidate_requests:2,temperature:'provider default',sampling_unit:'successful case response',target_qps:null,concurrent_end_users:null,note:'Serial case batches',authorization:'SECRET'}};
 const model={...SAMPLE_MODELS[0],latency_measurements:measurements};const artifact=await make({models:[model]});const saved=artifact.snapshot.models[0].latency_measurements;
 assert.equal(saved.dataset_sha256,'dataset-hash');assert.equal(saved.p95_input_tokens,400);assert.equal(saved.p95_output_tokens,120);assert.equal(saved.input_token_samples,3);assert.deepEqual(saved.samples,[2,2.5,3]);assert.equal(saved.conditions.max_parallel_candidate_requests,2);assert.equal(saved.conditions.target_qps,null);assert.equal(saved.conditions.sampling_unit,'successful case response');assert.equal(saved.conditions.authorization,undefined);await verifyDecision(artifact);
 assert.throws(()=>snapshotModel({...model,latency_measurements:{...measurements,samples:[{api_key:'SECRET'}]}}),/sample arrays/);
});

test('Currency uncertainty and explicit converted USD rates replay identically from locked evidence',async()=>{
 const foreign={...SAMPLE_MODELS[0],currency:'EUR',pricing_currency:undefined};const unknown=await make({models:[foreign]});assert.equal(unknown.snapshot.result.candidates[0].monthly_cost_usd,null);await verifyDecision(unknown);
 const converted={...foreign,pricing_currency:'USD',pricing_override:true,input_price_per_million:3.85,output_price_per_million:11,pricing_evidence:{id:'eu-contract',currency:'EUR',usd_per_currency:1.1,fx_source:'Supplied contract FX',fx_date:'2026-12-12',input_price_per_million:3.5,output_price_per_million:10}};
 const artifact=await make({models:[converted]});assert.equal(artifact.snapshot.result.candidates[0].monthly_cost_usd,49.5);const restored=await verifyDecision(artifact);assert.equal(restored.analysis.evaluatedModels[0].monthlyCost,49.5);assert.equal(restored.snapshot.models[0].pricing_evidence.currency,'EUR');
});

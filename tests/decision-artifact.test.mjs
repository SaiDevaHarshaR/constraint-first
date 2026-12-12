import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDecision,verifyDecision,canonicalJSON,sha256,encodeDecision,decodeDecision,snapshotModel,decisionMarkdown} from '../assets/decision-artifact.js';
import {attachPublicBenchmark} from '../assets/benchmark-library.js';
import {runCalculator} from '../engine/index.js';
import {createDecision as createV12Decision,verifyDecision as verifyV12Decision} from '../assets/decision-artifact-v12.js';
import {SAMPLE_MODELS,DEFAULT_CONSTRAINTS as C,DEFAULT_WORKLOAD as W} from '../data/models.js';
const weights={quality:.4,cost:.3,latency:.3};
const make=extra=>createDecision({models:SAMPLE_MODELS,constraints:C,workload:W,weights,priorities:{quality:40,cost:30,latency:30},title:'Decision / परीक्षण / 测试 🛰',...extra});
const resign=async envelope=>({...envelope,sha256:await sha256(envelope.snapshot)});

test('Published benchmark and provider-route provenance survive a locked artifact roundtrip',async()=>{
 const published=JSON.parse(await readFile(new URL('../data/aider-evidence.json',import.meta.url),'utf8'));
 const record=published.records.find(r=>r.catalog_ids.length&&r.quality.evidence.source_record_sha256);
 const model=attachPublicBenchmark({...SAMPLE_MODELS[0],id:record.catalog_ids[0],name:'Provenance roundtrip fixture',identity_status:'catalog_identifier',identity_source_url:'https://openrouter.ai/api/v1/models',identity_note:'Catalog identity is an assertion.',pricing_service_tier:'standard',provider_observation:{provider_name:'Provider fixture',service_tier:'standard',performance_provenance:{observed_at:'2026-12-12T00:00:00Z',measured_at:null,sample_size:null,workload_scope:null,applies_to_workload:false,api_key:'DO-NOT-SHARE'}}},record,published.snapshot);
 model.quality_dimensions.coding.evidence.retrieval.authorization='DO-NOT-SHARE';
 const artifact=await make({models:[model],constraints:{...C,minQuality:0,qualityDimension:'coding',qualityScale:record.quality.evidence.scale}});
 const restored=await decodeDecision(await encodeDecision(artifact));const checked=await verifyDecision(restored),saved=restored.snapshot.models[0],evidence=saved.quality_dimensions.coding.evidence;
 assert.equal(saved.identity_status,'catalog_identifier');assert.equal(saved.identity_source_url,model.identity_source_url);assert.equal(saved.identity_note,model.identity_note);
 assert.equal(saved.pricing_service_tier,'standard');assert.equal(saved.provider_observation.service_tier,'standard');assert.equal(saved.provider_observation.performance_provenance.applies_to_workload,false);assert.equal(saved.provider_observation.performance_provenance.sample_size,null);
 assert.equal(evidence.record_id,record.id);assert.equal(evidence.date,record.quality.evidence.date);assert.equal(evidence.method,record.quality.evidence.method);assert.equal(evidence.source_record_sha256,record.source_record_sha256);assert.equal(evidence.source_revision,record.quality.evidence.source_revision);assert.equal(evidence.source_snapshot_sha256,record.quality.evidence.source_snapshot_sha256);
 assert.equal(evidence.retrieval.observed_at,published.snapshot.observed_at);assert.equal(evidence.retrieval.content_sha256,published.snapshot.content_sha256);assert.equal(evidence.catalog_match_kind,record.match_kind);assert.equal(evidence.catalog_mapping_note,record.mapping_note);assert.equal(evidence.catalog_version_pinned,record.version_pinned);assert.equal(evidence.endpoint_verified,false);
 assert.equal(JSON.stringify(restored).includes('DO-NOT-SHARE'),false);assert.equal(checked.analysis.evaluatedModels[0].effectiveQuality,record.score);assert.equal(restored.snapshot.engine_version,'14.0.0');
 const overall=snapshotModel({...SAMPLE_MODELS[0],quality_evidence:model.quality_dimensions.coding.evidence});assert.deepEqual(overall.quality_evidence,evidence);
 assert.throws(()=>snapshotModel({...model,quality_evidence:{...evidence,retrieval:{origin:'x'.repeat(65)}}}),/retrieval/);
});

test('Frozen V14 decision bytes still verify and reproduce after additive provenance support',async()=>{
 const envelope=JSON.parse(await readFile(new URL('./fixtures/v14-decision-artifact.json',import.meta.url),'utf8'));
 const checked=await verifyDecision(envelope);assert.equal(checked.sha256,envelope.sha256);assert.equal(checked.snapshot.engine_version,'14.0.0');assert.deepEqual(checked.snapshot,envelope.snapshot);assert.equal(checked.analysis.evaluatedModels[0].monthlyCost,45);assert.equal(checked.analysis.evaluatedModels[0].effectiveQuality,84);
});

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

const measuredScope={avgResponseTokens:200,promptP50Tokens:300,promptP95Tokens:600,peakQps:2,concurrentUsers:4};
function measuredProfile(){return {id:'actual-probe-v1',source:'local measured probe / run-13',source_url:'https://example.test/evidence/run-13',date:'2026-12-12T11:00:00Z',measurement_kind:'end_to_end',workload_scope:{...measuredScope},conditions:{target_qps:2,actual_qps:1.7,concurrency_cap:4,observed_max_concurrency:3,network_included:true,note:'Measured fixture, not production evidence'},response_samples:[...Array.from({length:20},(_,i)=>({success:true,latency_seconds:(i+1)/10,input_tokens:300,output_tokens:200,requested_model:'test/model',effective_model:'test/model',started_at:'2026-12-12T10:00:00Z',finished_at:'2026-12-12T10:00:01Z',concurrency:2,target_qps:2})),{success:false,latency_seconds:60,input_tokens:null,output_tokens:null,requested_model:'test/model',effective_model:null}]};}
function empiricalModel(){return {...SAMPLE_MODELS[0],ttft_ms:null,output_tokens_per_second:null,latency_mode:'empirical_distribution',latency_profiles:[measuredProfile()],quality_dimensions:{coding:{score:85,evidence:{scale:'coding:v1',source:'golden-set-coding',date:'2026-12-12',method:'Exact grading',n:20}},safety:{score:96,evidence:{scale:'safety:v1',source:'human-reviewed-set',date:'2026-12-10',method:'Human review',n:25}},domain_specific:{score:70,evidence:{scale:'domain:v1',source:'domain set',date:'2026-12-11'}}}};}

test('Current engine freezes empirical P95 samples, failure counts, dimension minima and provenance through compression',async()=>{
 const m=empiricalModel(),constraints={...C,qualityMinimums:{coding:{min:80,scale:'coding:v1'},safety:{min:95,scale:'safety:v1'},domain_specific:{min:60,scale:'domain:v1'}}},workload={...W,...measuredScope,latencyStatistic:'p95',latencyProfileId:'actual-probe-v1'};
 Object.assign(m.latency_profiles[0].conditions,{prompt_sha256:'a'.repeat(64),prompt_characters:1200,max_output_tokens:300,same_prompt_repeated:true,sampling_note:'Repeated prompt, limited workload coverage'});
 Object.assign(m.latency_profiles[0].response_samples[0],{attempted:true,truncated:false,provider_wall_seconds:.09,provider:'Fixture route',system_fingerprint:'fixture-runtime-version'});m.latency_profiles[0].response_samples.at(-1).error_code='upstream_timeout';m.latency_profiles[0].response_samples.push({attempted:false,success:false,latency_seconds:null,error_code:'budget_exhausted'});
 const artifact=await make({models:[m],constraints,workload});assert.equal(artifact.snapshot.engine_version,'14.0.0');
 assert.deepEqual(artifact.snapshot.models[0].latency_profiles,m.latency_profiles);assert.deepEqual(artifact.snapshot.inputs.constraints.qualityMinimums,constraints.qualityMinimums);
 const row=artifact.snapshot.result.candidates[0];assert.equal(row.latency_seconds,1.9);assert.equal(row.latency_distribution.summary.n,20);assert.equal(row.latency_distribution.summary.failed,1);assert.equal(row.latency_distribution.summary.attempts,21);assert.equal(row.latency_distribution.summary.notAttempted,1);assert.equal(row.quality_checks.length,3);assert.equal(row.quality_checks.find(c=>c.dimension==='domain_specific').score,70);assert.equal(artifact.snapshot.models[0].latency_profiles[0].response_samples.at(-1).error_code,'budget_exhausted');
 const portable=await decodeDecision(await encodeDecision(artifact));assert.deepEqual(portable,artifact);const verified=await verifyDecision(portable);assert.equal(verified.analysis.rankedModels[0].estimatedLatency,1.9);assert.equal(verified.analysis.rankedModels[0].latencyDistribution.summary.date,m.latency_profiles[0].date);
 assert.match(decisionMarkdown(portable),/quality_checks/);assert.match(decisionMarkdown(portable),/latency_distribution/);
 m.latency_profiles[0].response_samples[0].latency_seconds=999;constraints.qualityMinimums.coding.min=100;assert.equal(artifact.snapshot.models[0].latency_profiles[0].response_samples[0].latency_seconds,.1);assert.equal(artifact.snapshot.inputs.constraints.qualityMinimums.coding.min,80);
});
test('V13 queue assumptions and service-only evidence reproduce without invented percentiles',async()=>{
 const m=empiricalModel(),p=m.latency_profiles[0];p.id='service-v1';p.measurement_kind='service_only';p.workload_scope={...measuredScope,peakQps:0,concurrentUsers:1};p.conditions={target_qps:0,concurrency_cap:1,network_included:false,queue_excluded:true};p.response_samples=[{success:true,latency_seconds:2},{success:true,latency_seconds:2}];
 const workload={...W,...measuredScope,peakQps:.2,concurrentUsers:1,latencyStatistic:'mean',queueScenario:{enabled:true,accepted:true,profileId:p.id,arrivalQps:.2,servers:1,additionalNetworkMs:100}};
 const a=await make({models:[m],workload});assert.deepEqual(a.snapshot.inputs.workload.queueScenario,workload.queueScenario);const saved=a.snapshot.result.candidates[0].latency_distribution;assert.equal(saved.mode,'queue_scenario');assert.equal(saved.p95,null);assert.ok(Math.abs(saved.value-(1/(.5-.2)+.1))<1e-9);
 const v=await verifyDecision(a);assert.equal(v.analysis.rankedModels[0].latencyMode,'queue_scenario');assert.equal(v.snapshot.models[0].latency_profiles[0].conditions.queue_excluded,true);
 const changed=structuredClone(a);changed.snapshot.inputs.workload.queueScenario.arrivalQps=.3;await assert.rejects(verifyDecision(await resign(changed)),/reproduce/);
});
test('V13 rejects malformed profiles and re-signed changed empirical summaries or dimensional checks',async()=>{
 for(const mutate of [m=>{m.latency_profiles[0].response_samples=[];},m=>{m.latency_profiles[0].response_samples[0].success='true';},m=>{m.latency_profiles[0].source='';},m=>{m.latency_profiles[0].conditions.target_qps=3;},m=>{delete m.latency_profiles[0].workload_scope.promptP95Tokens;}]){
  const m=empiricalModel();mutate(m);await assert.rejects(make({models:[m],workload:{...W,...measuredScope}}),/Invalid model evidence|profile|scope|sample/i);
 }
 const artifact=await make({models:[empiricalModel()],constraints:{...C,qualityMinimums:{coding:{min:80,scale:'coding:v1'}}},workload:{...W,...measuredScope,latencyStatistic:'p95'}});
 for(const mutate of [a=>{a.snapshot.result.candidates[0].quality_checks[0].score=99;},a=>{a.snapshot.result.candidates[0].latency_distribution.summary.failed=0;},a=>{a.snapshot.result.candidates[0].latency_distribution.summary.p95=1;},a=>{a.snapshot.models[0].latency_profiles[0].date='2026-12-11';}]){const changed=structuredClone(artifact);mutate(changed);await assert.rejects(verifyDecision(await resign(changed)),/reproduce/);}
});
test('New nested profile, dimension and queue fields do not leak unknown credentials',async()=>{
 const secret='NEW-PROFILE-SECRET',m=empiricalModel(),p=m.latency_profiles[0];p.api_key=secret;p.conditions.authorization=secret;p.response_samples[0].access_token=secret;p.workload_scope.password=secret;
 const a=await make({models:[m],constraints:{...C,qualityMinimums:{coding:{min:80,scale:'coding:v1',api_key:secret}}},workload:{...W,...measuredScope,queueScenario:{enabled:false,password:secret}}});
 assert.equal(JSON.stringify(a).includes(secret),false);await verifyDecision(a);assert.equal(a.snapshot.models[0].latency_profiles[0].response_samples[0].effective_model,'test/model');
});
test('Frozen V12 envelopes verify and share with their original engine, without silent version migration',async()=>{
 const original=await createV12Decision({models:SAMPLE_MODELS,constraints:C,workload:W,weights,priorities:{quality:40,cost:30,latency:30},title:'Frozen V12 decision'});
 const direct=await verifyV12Decision(original),throughV13=await verifyDecision(original);assert.equal(throughV13.snapshot.engine_version,'12.0.0');assert.equal(throughV13.sha256,original.sha256);assert.deepEqual(throughV13.analysis,direct.analysis);
 const portable=await decodeDecision(await encodeDecision(original));assert.deepEqual(portable,original);
 const changed=structuredClone(original);changed.snapshot.inputs.workload.latencyStatistic='p95';await assert.rejects(verifyDecision(await resign(changed)),/unsupported evidence|input fields/);
 const tampered=structuredClone(original);tampered.snapshot.result.candidates[0].monthly_cost_usd=0;await assert.rejects(verifyDecision(await resign(tampered)),/reproduce/);
});

/* Actual app/workbench/lab modules in a DOM double; API responses are explicit fixtures.
   No browser layout, provider availability, or real inference is asserted here. */
import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';

const model={id:'qwen/qwen-2.5-7b-instruct',name:'Checkpoint integration fixture',provider:'Fixture',demo:false,input_price_per_million:3.5,output_price_per_million:10,request_price_usd:0,quality_score:null,ttft_ms:100,output_tokens_per_second:50,context_window:128000,open_weights:true,pricing_source:'Local integration fixture, not market prices',latency_source:'Local integration fixture, not a measured service',quality_dimensions:{safety:{score:90,evidence:{kind:'user_estimate',source:'Local test fixture',scale:'fixture-safety-v1',method:'Test only'}}}};
const h=await createRootHarness({initialStorage:[['constraint.workspace.v9',JSON.stringify({models:[model]})]],fetchOverride:({pathname,response})=>pathname==='/models/freshness'?response({catalog:{status:'stale',observed_at:'2026-12-12T00:00:00Z',age_seconds:700,max_age_seconds:300,activation_max_age_seconds:86400,policy:'Fixture cache policy'},provider_metadata_ttl_seconds:600,scheduler_enabled:false}):pathname==='/models/evidence'?response({source_url:'https://openrouter.ai/api/v1/models/qwen/qwen-2.5-7b-instruct/endpoints',observed_at:'2026-12-12T00:00:00Z',content_sha256:'a'.repeat(64),stale:false,endpoints:[{provider_name:'Fixture route',tag:'fixture-route',input_price_per_million:3.5,output_price_per_million:10,cached_read_price_per_million:1.75,cached_write_price_per_million:null,batch_input_price_per_million:1.75,batch_output_price_per_million:5,request_price_usd:0,ttft_seconds:{p50:.1},throughput_tokens_per_second:{p50:50},raw_pricing:{}}]}):null});
const {$,document,container,input,change,tick,byText,chartUpdates,storage,requests}=h;
const row=()=>chartUpdates.at(-1).evaluatedModels.find(r=>r.model.id===model.id);
const savedModel=()=>JSON.parse(storage.get('constraint.workspace.v9')).models.find(m=>m.id===model.id);
const buttonContaining=(host,text)=>host.querySelectorAll('button').find(b=>b.textContent.includes(text));
assert.equal($('diagnostic-board').hidden,true);
assert.match($('workflow-rail').textContent,/1 real candidates/);
assert.match($('workflow-rail').textContent,/0 with quality evidence/);
await buttonContaining($('workflow-rail'),'Evidence').click();
assert.equal($('evidence-center').open,true);
await byText($('evidence-center'),'Check freshness policy').click();
assert.match($('evidence-center').textContent,/Catalog statusstale/);assert.match($('evidence-center').textContent,/700 s/);assert.match($('evidence-center').textContent,/300 s/);assert.equal(requests.some(r=>r.pathname==='/models/pins/check'),false);
assert.match($('evidence-center').textContent,/Historical publisher comparison/);
await byText($('evidence-center'),'Attach this benchmark').click();await tick();
assert.equal($('quality-dimension').value,'coding');
assert.equal(row().effectiveQuality,84.8);
assert.equal(savedModel().quality_dimensions.coding.evidence.endpoint_verified,false);
assert.equal(savedModel().quality_dimensions.coding.evidence.date,null);
assert.match($('quality-scale').value,/HumanEval/);

// The visible range updates the actual form immediately; missing discounted prices stay unknown.
input('lever-cacheReadPct','50');await tick();
assert.equal($('assume-cacheReadPct').value,'50');assert.equal(row().monthlyCost,null);
await byText($('evidence-center'),'Load provider evidence').click();
assert.match($('evidence-center').textContent,/Whole-response TPS/);
await byText($('evidence-center'),'Use this route’s listed prices').click();await tick();
assert.equal(row().monthlyCost,36.25);
input('lever-batchPct','20');input('lever-retryPct','10');await tick();
assert.ok(Math.abs(row().monthlyCost-36.85)<1e-8);
assert.equal(savedModel().provider_observation.throughput_kind,'whole_response_including_ttft');
assert.equal(savedModel().output_tokens_per_second,50,'Provider aggregate throughput must not overwrite the supplied decode estimate.');

// Additional quality gates filter on their own named scale before weighted ranking.
$('gate-safety').checked=true;change('gate-safety');input('gate-min-safety','91');input('gate-scale-safety','fixture-safety-v1');await tick();
assert.equal(row().qualified,false);assert.ok(row().failedConstraints.some(x=>String(x).includes('safety')));
input('gate-min-safety','90');await tick();assert.equal(row().qualified,true);
input('gate-scale-safety','different-scale');await tick();assert.equal(row().qualified,false);
input('gate-scale-safety','fixture-safety-v1');change('latency-statistic','p95');await tick();assert.equal(row().estimatedLatency,null);
change('latency-statistic','mean');$('gate-safety').checked=false;change('gate-safety');
for(const key of ['cacheReadPct','batchPct','retryPct'])input('lever-'+key,'0');await tick();
await byText($('evidence-center'),'Close').click();

// Side-by-side scenarios use the same evidence and leave the current inputs alone until Apply.
await $('analysis-depth').click();await tick();assert.equal($('live-scenarios').hidden,false);await byText($('live-scenarios'),'Copy current inputs to both').click();await tick();
input('scenario-live-0-budget','100');input('scenario-live-1-budget','30');await tick();
const results=$('live-scenarios').querySelectorAll('.scenario-live-result');
assert.match(results[0].textContent,/Checkpoint integration fixture/);assert.match(results[1].textContent,/No fully eligible/);
assert.equal($('budget').value,'100');
input('scenario-live-1-budget','200');input('scenario-live-1-volumeMultiplier','2');await tick();
await byText($('live-scenarios'),'Apply scenario B').click();await tick();assert.equal($('budget').value,'200');assert.equal(row().monthlyCost,90);

// Guest operation controls explain the exact boundary and make no private API request.
for(const name of ['services','monitor','integrations']){await $('operation-tab-'+name).click();assert.match($('operation-body').textContent,/Guests can calculate, import measurements, validate supplied answers/);}
assert.equal(requests.some(r=>/^\/(teams|services|monitor|integrations)/.test(r.pathname)),false);

// A locked decision hands its exact candidate and hash to the real local validation flow.
$('eval-name').value='Validation integration fixture';$('eval-cases').querySelector('[data-case-field="prompt"]').value='2 + 2?';$('eval-cases').querySelector('[data-case-field="reference"]').value='4';$('eval-cases').querySelector('[data-case-field="grading"]').value='exact';await $('eval-save').click();
await byText($('decisions-view'),'Capture current decision').click();
const decision=JSON.parse(storage.get('constraint.decisions.v12')).at(-1);
await byText($('decisions-view'),'Validate this exact recommendation').click();await tick();
assert.equal($('review-model-id').value,model.id);assert.match($('validation-origin').textContent,new RegExp(decision.envelope.sha256));
assert.equal($('review-answer-cases').querySelector('textarea').value,'');
$('review-answer-cases').querySelector('textarea').value='4';await $('review-grade').click();
assert.equal($('lab-evidence-panel').hidden,false);assert.match($('evidence-completion').textContent,/1/);assert.match($('review-statistics').textContent,/Wilson/);
await $('evidence-apply').click();assert.equal($('benchmark-evidence-review').open,true);
await byText($('benchmark-evidence-review'),'Apply evidence in Select').click();await tick();
assert.equal(savedModel().quality_score,100);assert.equal(savedModel().quality_evidence.kind,'exact_match');assert.equal(savedModel().quality_evidence.n,1);assert.match(savedModel().quality_evidence.ci_method,/Wilson/);
assert.equal($('quality-dimension').value,'overall');assert.match($('quality-scale').value,/exact match/);

// An imported probe requires scope acceptance and supplies P95 only for that exact workload.
const probe={schema:'constraint-latency-probe/v1',model_id:model.id,id:'fixture-probe',source:'Explicit integration fixture, no provider calls',observed_at:'2026-12-12T00:00:00Z',scope:{target_qps:.5,concurrency_cap:2},load:{target_qps:.5,concurrency_cap:2,observed_attempts_per_second:.2,max_observed_concurrency:2},response_samples:[2,6].map((seconds,i)=>({success:true,latency_seconds:seconds,input_tokens:20,output_tokens:100,requested_model:model.id,effective_model:model.id,concurrency:i+1,target_qps:.5}))};
$('queue-enabled').checked=true;change('queue-enabled');$('queue-accepted').checked=true;change('queue-accepted');await tick();
$('measure-import-file').files=[{size:1500,text:async()=>JSON.stringify(probe)}];await $('measure-import-file').onchange();
await $('measure-apply').click();assert.match($('measure-status').textContent,/Review and accept/);
$('measure-scope-accept').checked=true;await $('measure-apply').click();await tick();
assert.equal($('latency-statistic').value,'p95');assert.equal(row().estimatedLatency,6);assert.equal(row().qualified,false);
assert.equal($('queue-enabled').checked,false,'Applying an end-to-end profile must remove the former service-only queue scenario.');
assert.equal(savedModel().latency_profiles[0].conditions.network_included,true);
assert.equal(savedModel().latency_profiles[0].workload_scope.peakQps,.5);
assert.match(savedModel().latency_profiles[0].source,/unverified/);
assert.equal(requests.some(r=>['/jobs','/guest/compare','/measurements/latency'].includes(r.pathname)),false);
const ids=container.querySelectorAll('[id]').map(e=>e.id);assert.equal(new Set(ids).size,ids.length);
h.cleanup();
console.log('PASS V13 DOM double: public-evidence attachment, immediate cost levers with unknown-price handling, named quality gates, parallel scenarios, guest operations boundary, decision-hash validation handoff, supplied-answer grading/evidence application and explicit measured P95 scope. No real browser, catalog or provider calls.');

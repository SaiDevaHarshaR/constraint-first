/* Real V14 modules with explicit API fixtures and a DOM double. No native-browser claim. */
import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';

const constraints={budget:100,minQuality:80,maxLatency:5,requiredContext:32000,requiresOpenWeights:false};
const workload={inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200};
const base={name:'Supplied assurance fixture',demo:false,context_window:128000,open_weights:true,input_price_per_million:2,output_price_per_million:8,quality_score:90,ttft_ms:100,output_tokens_per_second:100,quality_evidence:{scale:'fixture-overall'},quality_dimensions:{safety:{score:91,evidence:{scale:'fixture-safety'}}}};
const models=[{...base,id:'fixture/assurance-a'},{...base,id:'fixture/assurance-b',name:'Second supplied fixture',quality_score:88}];
let apiVersion='13.0';
const h=await createRootHarness({initialStorage:[['constraint.workspace.v9',JSON.stringify({models,constraints,workload,shortlist:models.map(m=>m.id)})]],fetchOverride:({pathname,response})=>pathname==='/health'?response({version:apiVersion,account_mode:'multi',guest:true,key_configured:false}):null});
const {$,input,change,tick,byText,storage,chartUpdates,requests}=h;
const row=()=>chartUpdates.at(-1).evaluatedModels.find(r=>r.model.id===models[0].id);
const saved=()=>JSON.parse(storage.get('constraint.workspace.v9'));
const buttonContaining=(host,text)=>host.querySelectorAll('button').find(b=>b.textContent.includes(text));

// Stale frontend/backend combinations are visible instead of silently claiming an upgrade.
assert.equal($('build-status').dataset.state,'mismatch');assert.match($('build-status').textContent,/Frontend 14\.0 · API 13\.0/);
apiVersion='14.0.0';await byText($('build-status'),'Check connection').click();assert.equal($('build-status').dataset.state,'ready');
assert.match($('cost-coverage-note').textContent,/\$0 means excluded/);

// The actual hard-filter loop reacts to a strictness change, while exploration retains estimates.
assert.equal($('assurance-mode').value,'explore');assert.equal(row().qualified,true);assert.equal(row().evidenceReadiness.ready,false);
change('assurance-mode','strict');await tick();assert.equal(row().qualified,false);assert.equal(saved().constraints.evidencePolicy.mode,'strict');
assert.match($('assurance-summary').textContent,/Evidence requirements enforced/);
await byText($('assurance-summary'),'Inspect evidence readiness').click();assert.equal($('assurance-dialog').open,true);
assert.match($('assurance-dialog').textContent,/no attributable source/i);assert.match($('assurance-dialog').textContent,/date is missing/);assert.match($('assurance-dialog').textContent,/interval with bounds/);assert.match($('assurance-dialog').textContent,/not an independent audit/);
const q=row().evidenceReadiness.metrics.quality[0];assert.equal(q.source,null);assert.equal(q.date,null);assert.equal(q.n,null);assert.equal(q.interval.valid,false);assert.equal(q.review.verified,false);
assert.equal(saved().models[0].quality_evidence.reviewed_by,undefined,'No reviewer identity may be synthesized from opening a checklist.');
await byText($('assurance-dialog'),'Close').click();change('assurance-mode','explore');await tick();assert.equal(row().qualified,true);

// Named hard quality gates and the evidence policy survive a workload-only preset and a locked record.
$('gate-safety').checked=true;change('gate-safety');input('gate-min-safety','90');input('gate-scale-safety','fixture-safety');input('assurance-quality-minSamples','35');input('assurance-asof','2026-12-12T00:00:00Z');await tick();
const policy=JSON.parse(JSON.stringify(saved().constraints.evidencePolicy)),minimums=JSON.parse(JSON.stringify(saved().constraints.qualityMinimums));
change('scenario','support50k');await tick();assert.deepEqual(saved().constraints.evidencePolicy,policy);assert.deepEqual(saved().constraints.qualityMinimums,minimums);
assert.equal(saved().workload.inputTokens,15000000);assert.equal(saved().workload.outputTokens,5000000);

// The Select shortlist CTA stages the same set for every exact candidate without an inference call.
$('eval-name').value='Assurance same-set fixture';$('eval-cases').querySelector('[data-case-field="prompt"]').value='2 + 2?';$('eval-cases').querySelector('[data-case-field="reference"]').value='4';$('eval-cases').querySelector('[data-case-field="grading"]').value='exact';await $('eval-save').click();
assert.equal($('validate-shortlist').disabled,false);assert.match($('validate-shortlist').textContent,/\(2\)/);await $('validate-shortlist').click();await tick();
assert.match($('validation-model').textContent,/2 fixed models/);assert.equal($('review-answer-model').options.length,2);assert.match($('validation-plan').textContent,/No API key|supplied|local|Guest/i);
assert.equal(requests.some(r=>['/jobs','/compare','/guest/compare'].includes(r.pathname)),false);
await byText($('decisions-view'),'Capture current decision').click();const decision=JSON.parse(storage.get('constraint.decisions.v12')).at(-1);
assert.equal(decision.envelope.snapshot.engine_version,'14.0.0');assert.deepEqual(decision.envelope.snapshot.inputs.constraints.evidencePolicy,policy);assert.deepEqual(decision.envelope.snapshot.inputs.constraints.qualityMinimums,minimums);
await byText($('decisions-view'),'Open locked snapshot').click();await tick();assert.equal($('assurance-mode').disabled,true);assert.equal($('gate-min-safety').disabled,true);assert.equal($('assurance-quality-minSamples').value,'35');
await byText($('shared-scenario-banner'),'Unlock and edit').click();await tick();assert.deepEqual(saved().constraints.evidencePolicy,policy);assert.deepEqual(saved().constraints.qualityMinimums,minimums);assert.equal($('gate-min-safety').disabled,false);
h.cleanup();

// A P95 interval is computed from actual fixture samples, reviewed, and attached explicitly.
const profile={id:'fixture-recorded-profile',model_id:models[0].id,measurement_kind:'end_to_end',source:'Explicit recorded test fixture; not provider measurements',date:'2026-12-01T00:00:00Z',method:'Test fixture response wall-clock samples',workload_scope:{avgResponseTokens:200,promptP50Tokens:20,promptP95Tokens:20,peakQps:.5,concurrentUsers:2},conditions:{network_included:true,target_qps:.5,actual_qps:.45,concurrency_cap:2,observed_max_concurrency:2},response_samples:[1,2,3,4,5].map((seconds,i)=>({success:true,latency_seconds:seconds,input_tokens:20,output_tokens:200,requested_model:models[0].id,effective_model:models[0].id,concurrency:1+i%2,target_qps:.5}))};
const measured={...models[0],latency_mode:'empirical_distribution',latency_profiles:[profile]};
const a=await createRootHarness({initialStorage:[['constraint.workspace.v9',JSON.stringify({models:[measured],constraints,workload:{...workload,...profile.workload_scope,latencyStatistic:'p95'}})]]});
const getProfile=()=>JSON.parse(a.storage.get('constraint.workspace.v9')).models[0].latency_profiles[0];
await buttonContaining(a.$('workflow-rail'),'Evidence').click();assert.equal(a.$('latency-bootstrap-attach').hidden,true);
await a.$('latency-bootstrap-calculate').click();await a.tick();assert.equal(getProfile().intervals,undefined);assert.match(a.$('latency-bootstrap-result').textContent,/95% interval/);assert.match(a.$('latency-bootstrap-result').textContent,/n=5/);assert.equal(a.$('latency-bootstrap-attach').hidden,false);
await a.$('latency-bootstrap-attach').click();await a.tick();const attached=getProfile(),interval=attached.intervals.p95;
assert.equal(interval.n,5);assert.equal(interval.confidence,.95);assert.equal(interval.seed,1729);assert.equal(interval.repetitions,500);assert.match(interval.method,/Percentile bootstrap/);assert.ok(interval.low<=5&&interval.high>=5);
assert.deepEqual(attached.response_samples,profile.response_samples);assert.equal(attached.date,profile.date);assert.equal(attached.source,profile.source);

// A computed interval must not apply to a changed profile through a retained event handler.
await a.$('latency-bootstrap-calculate').click();await a.tick();const staleAttach=a.$('latency-bootstrap-attach');const importBox=a.$('evidence-center').querySelector('textarea[aria-label="Measured latency profile JSON"]');
importBox.value=JSON.stringify({...attached,intervals:undefined,date:'2026-12-02T00:00:00Z',response_samples:[...profile.response_samples,{...profile.response_samples[0],latency_seconds:9}]});
await a.byText(a.$('evidence-center'),'Review and attach profile').click();await a.tick();const revised=getProfile();await staleAttach.click();assert.deepEqual(getProfile(),revised);assert.match(a.$('evidence-center').textContent,/profile changed/);

await a.byText(a.$('evidence-center'),'Close').click();await a.byText(a.$('decisions-view'),'Capture current decision').click();await a.byText(a.$('decisions-view'),'Open locked snapshot').click();await a.tick();
await buttonContaining(a.$('workflow-rail'),'Evidence').click();await a.$('latency-bootstrap-calculate').click();await a.tick();assert.equal(a.$('latency-bootstrap-attach').disabled,true);
assert.equal(a.requests.some(r=>['/jobs','/compare','/guest/compare','/measurements/latency'].includes(r.pathname)),false);
a.cleanup();
console.log('PASS V14 assurance DOM double: immediate evidence-mode filtering, explicit missing provenance, no synthetic reviewer, shortlist staging, release mismatch, policy/gates through preset and lock, explicit bootstrap interval attach with unchanged provenance and stale/locked guards. No native layout or provider claims.');

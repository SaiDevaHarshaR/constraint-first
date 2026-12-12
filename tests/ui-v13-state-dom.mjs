/* State-transition regressions in the real app modules; DOM double, no browser claim. */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRootHarness} from './root-dom-harness.mjs';

const constraints={budget:100,minQuality:80,maxLatency:5,requiredContext:32000,requiresOpenWeights:false};
const workload={inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200};
const model={id:'fixture/state',name:'State regression fixture',input_price_per_million:3.5,output_price_per_million:10,quality_score:90,ttft_ms:100,output_tokens_per_second:100,context_window:128000,open_weights:true,demo:false,quality_evidence:{scale:'fixture-overall'},quality_dimensions:{'domain.safety':{score:85,evidence:{scale:'fixture-domain'}},toString:{score:95,evidence:{scale:'fixture-own-key'}}}};
const c={...constraints,qualityMinimums:{'domain.safety':{min:90,scale:'fixture-domain'},toString:{min:90,scale:'fixture-own-key'}}};
const h=await createRootHarness({initialStorage:[['constraint.workspace.v9',JSON.stringify({models:[model],constraints:c,workload})]]});
const {$,byText,tick,context,window,blobs,chartUpdates,input,storage}=h;
assert.equal(chartUpdates.at(-1).evaluatedModels[0].qualified,false);
await $('analysis-depth').click();await $('diagnostic-tab-gaps').click();
await byText($('diagnostic-gaps'),'Review & apply').click();await tick();
let saved=JSON.parse(storage.get('constraint.workspace.v9'));
assert.equal(saved.constraints.qualityMinimums['domain.safety'].min,85);
assert.equal(saved.constraints.qualityMinimums.toString.scale,'fixture-own-key');
assert.equal(chartUpdates.at(-1).evaluatedModels[0].qualified,true);

// V12 imports keep their original hash/version when the actual main export button is used.
vm.runInContext('globalThis.fixtureInput=JSON.parse('+JSON.stringify(JSON.stringify({models:[model],constraints,workload,weights:{quality:.4,cost:.3,latency:.3}}))+');',context);
const envelope=await vm.runInContext('__modules["assets/decision-artifact-v12.js"].createDecision(fixtureInput)',context);
context.frozenEnvelope=envelope;
const link=await vm.runInContext('__modules["assets/decision-artifact.js"].encodeDecision(frozenEnvelope)',context);
context.location.hash='#decision='+link;window.dispatchEvent({type:'hashchange'});await tick();await tick();
assert.equal($('budget').disabled,true);assert.match($('shared-scenario-banner').textContent,/engine 12\.0\.0/);
await $('export-json').click();const exported=JSON.parse(await blobs.at(-1).text());
assert.equal(exported.sha256,envelope.sha256);assert.equal(exported.snapshot.engine_version,'12.0.0');
await byText($('shared-scenario-banner'),'Unlock and edit').click();
assert.equal($('gate-min-safety').disabled,true,'An unchecked quality gate stays disabled after unlock.');

// A new inputs-only legacy link must not retain the last locked calculation.
context.location.hash='#shared='+encodeURIComponent(JSON.stringify({constraints:{...constraints,budget:10},workload,weights:{quality:.4,cost:.3,latency:.3},priorityValues:{quality:40,cost:30,latency:30}}));
window.dispatchEvent({type:'hashchange'});await tick();
assert.equal(chartUpdates.at(-1).constraints.budget,10);assert.equal(chartUpdates.at(-1).evaluatedModels[0].qualified,false);
assert.match($('recommendation-content').textContent,/No models meet all hard limits/);
await byText($('shared-scenario-banner'),'Unlock and edit').click();
input('budget','');assert.match($('diagnostic-gaps').textContent,/Correct the calculator inputs/);
h.cleanup();

// Large-pool updates suppress the prior recommendation/diagnostics while the latest job runs.
const many=Array.from({length:300},(_,i)=>({...model,id:'fixture/state-'+i,name:'State '+i}));
const a=await createRootHarness({initialStorage:[['constraint.workspace.v9',JSON.stringify({models:many,constraints,workload})]]});
await a.tick();await a.$('analysis-depth').click();await a.$('diagnostic-tab-score').click();
a.input('budget','40');a.input('budget','10');
assert.match(a.$('diagnostic-score').textContent,/Updating the analysis/);
await a.tick();await a.tick();assert.equal(a.chartUpdates.at(-1).constraints.budget,10);
assert.equal(a.chartUpdates.at(-1).evaluatedModels.filter(r=>r.qualified).length,0);
a.input('budget','');await a.tick();await a.tick();
assert.match(a.$('diagnostic-score').textContent,/Correct the calculator inputs/);
assert.equal(a.$('candidate-rows').children.length,0);
a.cleanup();
console.log('PASS V13 state DOM double: dotted/prototype-named quality gates, relaxation preservation, exact frozen-V12 main export, unlock gating, fresh legacy imports, stale-result suspension and invalid-input cleanup. Worker execution uses the explicit fallback in this fixture.');

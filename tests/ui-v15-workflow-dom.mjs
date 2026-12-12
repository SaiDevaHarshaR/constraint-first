/* Explicit published-data and operations fixtures; no real provider or rendered-layout claim. */
import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';

const id='fixture/fixed-public-checkpoint',stamp='2026-12-12T10:00:00Z';
const model={id,name:'Catalog fixture',provider:'Fixture',demo:false,input_price_per_million:2,output_price_per_million:8,request_price_usd:0,quality_score:null,context_window:128000,open_weights:true,ttft_ms:null,output_tokens_per_second:null};
const record={id:'fixture-aider-run',checkpoint:'fixed-public-checkpoint',display_name:'Published fixture',catalog_ids:[id],benchmark:'Fixture benchmark',n:40,reported_at:'2025-04-01',settings:{command:'explicit test fixture'},quality:{score:85,dimension:'coding',evidence:{kind:'public_benchmark',scale:'fixture-published-coding',source:'Fixture publisher',source_url:'https://example.test/benchmark',date:'2025-04-01',method:'Explicit source fixture',n:40,ci_low:70,ci_high:92,confidence_level:.95,ci_method:'Fixture interval',endpoint_verified:false}},limitations:['Explicit historical fixture; not a measured provider endpoint.']};
const h=await createRootHarness({fetchOverride:({pathname,response})=>pathname==='/evidence/public'?response({source:{label:'Fixture public benchmark',url:'https://example.test/benchmark',license:'Test only'},snapshot:{observed_at:stamp,origin:'bundled'},records:[record]}):pathname==='/models'?response({models:[model],count:1}):null});
const {$,byText,tick,change,input,storage,requests}=h;
assert.equal($('evaluation-pane-dataset').hidden,false);assert.equal($('evaluation-pane-review').hidden,true);
await $('evaluation-step-review').click();assert.equal($('evaluation-pane-review').hidden,false);assert.equal($('evaluation-pane-dataset').hidden,true);
$('evaluation-step-review').onkeydown({key:'Home',preventDefault(){}});assert.equal($('evaluation-pane-dataset').hidden,false);assert.equal($('evaluation-step-dataset').getAttribute('aria-selected'),'true');
assert.equal(Boolean($('evaluation-extra-tools').open),false);assert.equal($('bench-progress').parentNode,$('evaluations-view'));

await $('task-benchmarks').click();await tick();assert.equal($('benchmark-library').open,true);assert.match($('benchmark-library').textContent,/2025-04-01/);assert.match($('benchmark-library').textContent,/40/);
await byText($('benchmark-library'),'Find matching catalog listing').click();await tick();
const add=byText($('benchmark-library'),'Add listing and attach benchmark');assert.ok(add);await add.click();
assert.match($('benchmark-library').textContent,/acknowledge its historical/);assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).models.length,0);
$('benchmark-ack-0').checked=true;await add.click();await tick();
const saved=JSON.parse(storage.get('constraint.workspace.v9'));assert.equal(saved.models.length,1);assert.equal(saved.models[0].id,id);assert.equal(saved.models[0].quality_dimensions.coding.evidence.date,'2025-04-01');assert.equal(saved.models[0].quality_dimensions.coding.evidence.endpoint_verified,false);assert.equal(saved.models[0].output_tokens_per_second,null);assert.equal(saved.constraints.qualityDimension,'coding');assert.equal(saved.constraints.qualityScale,'fixture-published-coding');
await byText($('benchmark-library'),'Close').click();

await $('task-scenarios').click();await tick();assert.equal($('live-scenarios').hidden,false);
await $('task-dimensions').click();assert.equal($('quality-gates').open,true);
input('lever-cacheReadPct','40');await tick();assert.match($('live-assumption-summary').textContent,/40% cached input/);
input('lever-batchPct','25');await tick();assert.match($('live-assumption-summary').textContent,/25% batch/);

$('eval-name').value='First fixed set';$('eval-cases').querySelector('[data-case-field="prompt"]').value='2+2?';$('eval-cases').querySelector('[data-case-field="reference"]').value='4';$('eval-cases').querySelector('[data-case-field="grading"]').value='exact';await $('eval-save').click();
await byText($('workflow-rail'),'Validate recommendation')?.click();
// The exact candidate is staged from the evidence workspace even when no latency is known.
await $('task-benchmarks').click();await tick();await byText($('benchmark-library'),'Attach to Catalog fixture').click(); // acknowledgement reset is deliberate
$('benchmark-ack-0').checked=true;await byText($('benchmark-library'),'Attach to Catalog fixture').click();await tick();
await byText($('benchmark-library'),'Validate on my golden set').click();await tick();
assert.equal($('evaluation-pane-review').hidden,false);assert.match($('evaluation-context').textContent,/First fixed set/);assert.match($('validation-blockers').textContent,/Hosted execution requires sign-in/);
await $('evaluation-step-validate').click();assert.equal($('evaluation-pane-validate').hidden,false);assert.match($('validation-set-select').textContent,/First fixed set/);
assert.equal(requests.some(r=>['/jobs','/compare','/guest/compare','/measurements/latency'].includes(r.pathname)),false);
h.cleanup();
console.log('PASS V15 workflow DOM: published source attachment, current catalog match, historical acknowledgement, preserved unknown speed, visible scenario/dimension/assumption controls, focused evaluation tabs and exact-set handoff with explicit execution blockers.');

/* Actual shortlist laboratory modules in a DOM double; providers are fixtures. */
import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';
const models=['alpha','beta'].map((id,i)=>({id:'fixture/'+id+':free',name:'Explicit '+id+' fixture',demo:false,is_router:false,provider:'Fixture',executable:true,free_to_run:true,input_price_per_million:0,output_price_per_million:0,request_price_usd:0,catalog_version:'fixture-v4',content_sha256:String(i+1).repeat(64)}));
const dataset={id:'fixture-set',name:'Three supplied cases',version:4,content_sha256:'c'.repeat(64),cases:[{prompt:'2+2?',reference:'4',grading:'exact'},{prompt:'3+3?',reference:'6',grading:'exact'},{prompt:'4+4?',reference:'8',grading:'exact'}]};
const applications=[];
const h=await createRootHarness({guestMode:true});
const {$,context,requests}=h;
$('playground-view').replaceChildren();$('evaluations-view').replaceChildren();
const lab=context.__modules['lab.js'].initLab({guestMode:true,onBenchmarkEvidence:(row,run)=>applications.push({row,run})});await h.tick();
const staged=await lab.prepareShortlistValidation({models,dataset,source:'decision',decisionId:'record-123',decisionSha256:'d'.repeat(64)});
assert.equal(staged.status,'local_ready');assert.deepEqual(Array.from(staged.model_ids),models.map(m=>m.id));assert.equal(staged.focus_id,'review-answer-model');assert.equal($('review-model-id').disabled,true);assert.match($('validation-model').textContent,/2 fixed models/);assert.match($('validation-dataset').textContent,/version 4/);assert.equal(requests.some(r=>r.pathname==='/jobs'),false);
const answer=(index,value)=>{$('review-answer-cases').querySelector('[data-answer-case="'+index+'"]').value=value;};
answer(0,'4');answer(1,'6');answer(2,'8');
$('review-answer-model').value=models[1].id;$('review-answer-model').onchange();assert.equal($('review-answer-cases').querySelector('[data-answer-case="0"]').value,'');
answer(0,'4');answer(1,'not six');$('review-answer-cases').querySelector('[data-answer-status="2"]').value='failed';
$('review-answer-model').value=models[0].id;$('review-answer-model').onchange();assert.equal($('review-answer-cases').querySelector('[data-answer-case="2"]').value,'8');
$('review-measured-at').value='2026-12-01T10:00';$('review-measurement-source').value='User supplied deployment run 123';await $('review-grade').click();
assert.match($('evidence-completion').textContent,/5 \/ 6/);assert.match($('review-statistics').textContent,/Paired win-rate matrix/);assert.match($('evidence-candidate-readiness').textContent,/95% interval/);
$('evidence-apply-model').value=models[1].id;await $('evidence-apply-model').onchange();assert.equal($('evidence-apply').disabled,true);assert.match($('evidence-candidate-readiness').textContent,/1 failed/);
$('evidence-apply-model').value=models[0].id;await $('evidence-apply-model').onchange();assert.equal($('evidence-apply').disabled,false);await $('evidence-apply').click();
assert.equal(applications.length,1);const applied=applications[0];assert.equal(applied.row.model,models[0].id);assert.equal(applied.run.measurement_observed_at,'2026-12-01T10:00:00.000Z');assert.equal(applied.run.dataset_sha256,dataset.content_sha256);
assert.deepEqual(Array.from(applied.run.validation_context.model_ids),models.map(m=>m.id));assert.equal(applied.run.validation_context.model_pins[1].catalog_sha256,models[1].content_sha256);assert.equal(applied.run.validation_context.decision_sha256,'d'.repeat(64));
assert.equal(applied.run.cases[2].results.find(r=>r.requested_model===models[1].id).quality_score,null);
assert.equal(requests.some(r=>['/jobs','/compare','/guest/compare','/runs'].includes(r.pathname)),false);
await assert.rejects(lab.prepareShortlistValidation({models:[models[0],{...models[1],id:'openrouter/free'}],dataset}),/fixed real model IDs/);
await assert.rejects(lab.prepareShortlistValidation({models:[models[0],models[0]],dataset}),/distinct exact model IDs/);
h.cleanup();

// Hosted workflow verifies full shortlist, exact set, team synchronization and call caps.
let bench,configuredLimit=24;
const hosted=await createRootHarness({guestMode:false,fetchOverride:({pathname,body,response})=>{
 if(pathname==='/health')return response({version:'15.0',key_configured:true,account_mode:'multi',execution_limits:{benchmark_max_calls:configuredLimit}});
 if(pathname==='/models')return response({models,count:2});
 if(pathname==='/datasets')return response([dataset]);
 if(pathname==='/teams')return response({teams:[{id:'team-edit',name:'Editor team',role:'editor'},{id:'team-view',name:'Viewer team',role:'viewer'}]});
 if(pathname==='/jobs')return response({id:'shortlist-job',status:'completed',result:bench});
 return null;
}});
const q=hosted.$,c=hosted.context,workspaceEvents=[];q('playground-view').replaceChildren();q('evaluations-view').replaceChildren();
const hostedLab=c.__modules['lab.js'].initLab({guestMode:false,getApiBase:()=> 'http://localhost:8000',onBenchmarkEvidence:()=>{}});await hosted.tick();
hosted.document.addEventListener('constraint-workspace-change',e=>{if(e.detail.source==='evaluations')workspaceEvents.push(e.detail);});
hosted.document.dispatchEvent(new c.CustomEvent('constraint-workspace-change',{detail:{team_id:'team-edit',source:'operations'}}));await hosted.tick();assert.equal(q('eval-team-scope').value,'team-edit');
const ready=await hostedLab.prepareShortlistValidation({models,dataset,source:'decision',decisionSha256:'e'.repeat(64)});assert.equal(ready.status,'ready');assert.match(q('validation-plan').textContent,/6 generation\/judge calls/);
bench=c.__modules['assets/lab-research.js'].normalizeImportedRun({dataset,measurement_observed_at:'2026-12-01T10:00:00Z',responses:models.flatMap(m=>dataset.cases.map((sample,index)=>({case_index:index,model_id:m.id,answer:sample.reference})))});bench.source='live_benchmark';bench.run_id='saved-shortlist';
await q('validation-live').click();const post=hosted.requests.findLast(r=>r.pathname==='/jobs').body;assert.deepEqual(post.payload.model_ids,models.map(m=>m.id));assert.equal(post.payload.dataset_id,dataset.id);assert.equal(post.payload.team_id,'team-edit');
q('eval-team-scope').value='team-view';await q('eval-team-scope').onchange();assert.equal(q('validation-live').disabled,true);assert.equal(workspaceEvents.at(-1).team_id,'team-view');
hosted.document.dispatchEvent(new c.CustomEvent('constraint-workspace-change',{detail:{team_id:'not-my-team',source:'decisions'}}));await hosted.tick();assert.equal(q('eval-team-scope').value,'team-view');assert.match(q('eval-team-status').textContent,/not in your current memberships/);
hosted.document.dispatchEvent(new c.CustomEvent('constraint-workspace-change',{detail:{team_id:'team-edit',source:'operations'}}));await hosted.tick();
const large={...dataset,id:'fixture-too-large',cases:Array.from({length:13},(_,i)=>({prompt:'Case '+i,reference:'answer',grading:'exact'}))};const before=hosted.requests.filter(r=>r.pathname==='/jobs').length;
const blocked=await hostedLab.prepareShortlistValidation({models,dataset:large,start:true});assert.equal(blocked.status,'blocked');assert.equal(q('validation-live').disabled,true);assert.match(q('validation-plan').textContent,/26 generation\/judge calls/);assert.equal(hosted.requests.filter(r=>r.pathname==='/jobs').length,before);
configuredLimit=40;await q('lab-check').click();const twenty={...dataset,id:'fixture-20',cases:Array.from({length:20},(_,i)=>({prompt:'Case '+i,reference:'answer',grading:'exact'}))};await hostedLab.prepareShortlistValidation({models,dataset:twenty});assert.equal(q('validation-live').disabled,false);assert.match(q('validation-plan').textContent,/40 generation\/judge calls/);assert.match(q('benchmark-call-limit').textContent,/Host limit: 40/);assert.equal(q('eval-cases').children.length,20,'Visual editor retains the complete 20-case set without silently dropping rows.');
hosted.cleanup();

// A newly created team is verified against a fresh roster. A later unauthorized event
// cannot cancel an earlier legitimate change; a newer valid selection always wins.
let roster=[{id:'known-team',name:'Known team',role:'editor'}],deferRosters=false;const pendingRosters=[];
const scoped=await createRootHarness({guestMode:false,fetchOverride:async({pathname,response})=>{
 if(pathname==='/teams'){if(deferRosters)await new Promise(resolve=>pendingRosters.push(resolve));return response({teams:roster});}
 return null;
}});
const scopeEvent=(id,source='decisions')=>scoped.document.dispatchEvent(new scoped.context.CustomEvent('constraint-workspace-change',{detail:{team_id:id,source}}));
scopeEvent('known-team');await scoped.tick();assert.equal(scoped.$('eval-team-scope').value,'known-team');
roster=[...roster,{id:'created-team',name:'Newly created team',role:'owner'}];deferRosters=true;scopeEvent('created-team');scopeEvent('unauthorized-team','operations');
for(const resolve of pendingRosters.splice(0))resolve();await scoped.tick();assert.equal(scoped.$('eval-team-scope').value,'created-team','A later unauthorized request must not cancel a verified new-team handoff.');
roster=[...roster,{id:'older-pending-team',name:'Older pending request',role:'editor'}];scopeEvent('older-pending-team');scopeEvent('known-team','operations');for(const resolve of pendingRosters.splice(0))resolve();await scoped.tick();assert.equal(scoped.$('eval-team-scope').value,'known-team','A stale roster response must not overwrite the latest authorized selection.');
const calls=scoped.requests.filter(r=>r.pathname==='/teams').length;scopeEvent('created-team','external-event');await scoped.tick();assert.equal(scoped.$('eval-team-scope').value,'known-team');assert.equal(scoped.requests.filter(r=>r.pathname==='/teams').length,calls);
scoped.cleanup();
console.log('PASS V14 lab DOM double: exact 2-model same-set validation, fixed pin/decision lineage, guest per-model drafts with explicit failures, unknown/import-time distinction, applicable intervals, selected-model apply, authorized shared-team events and full-call cap without dropping models. No real inference or browser layout claim.');

/* Hosted laboratory contracts in a DOM double. All network results are named fixtures. */
import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';
const models=['candidate','judge-a','judge-b'].map(id=>({id:'fixture/'+id+':free',name:'Explicit '+id+' fixture',provider:'Fixture',demo:false,executable:true,free_to_run:true,request_price_usd:0,input_price_per_million:0,output_price_per_million:0}));
const dataset={id:'set-fixture-v3',name:'Versioned backend fixture',version:3,lineage_id:'set-fixture-v1',parent_id:'set-fixture-v2',content_sha256:'b'.repeat(64),cases:[{prompt:'2+2?',reference:'4',grading:'judge'},{prompt:'3+3?',reference:'6',grading:'judge'}]};
let benchData,finishProbe;const measurements=[],applications=[],navigations=[];
const probe={schema:'constraint-latency-probe/v1',id:'fixture-probe',model_id:models[0].id,source:'Mocked bounded probe; no network calls',observed_at:'2026-12-12T00:00:00Z',scope:{prompt_sha256:'c'.repeat(64),prompt_characters:4,max_output_tokens:256,same_prompt_repeated:true,target_qps:.5,concurrency_cap:2,sampling_note:'Repeated-prompt fixture'},load:{target_qps:.5,observed_attempts_per_second:.2,concurrency_cap:2,max_observed_concurrency:2},response_samples:[{success:true,attempted:true,latency_seconds:2,provider_wall_seconds:1.9,input_tokens:20,output_tokens:10,concurrency:1,target_qps:.5,effective_model:models[0].id},{success:true,attempted:true,latency_seconds:6,provider_wall_seconds:5.9,input_tokens:20,output_tokens:10,concurrency:2,target_qps:.5,effective_model:models[0].id},{success:false,attempted:false,latency_seconds:null,error_code:'daily_call_limit',input_tokens:null,output_tokens:null}]};
const h=await createRootHarness({guestMode:false,fetchOverride:({pathname,body,response})=>{
  if(pathname==='/health')return response({account_mode:'multi',key_configured:true,guest:false});
  if(pathname==='/models')return response({models,count:models.length,observed_at:'2026-12-12T00:00:00Z'});
  if(pathname==='/datasets')return response([dataset]);
  if(pathname==='/teams')return response({teams:[{id:'team-editor',name:'Engineering fixture',role:'editor'},{id:'team-reader',name:'Read-only fixture',role:'viewer'}]});
  if(pathname==='/jobs')return response({id:'bench-fixture',status:'completed',completed_calls:6,total_calls:6,result:benchData});
  if(pathname==='/measurements/latency'){measurements.push(body);return response({id:'probe-fixture',status:'queued',total_calls:3,completed_calls:0,phase:'Bounded fixture queued'});}
  if(pathname==='/jobs/probe-fixture')return new Promise(resolve=>{finishProbe=()=>resolve(response({id:'probe-fixture',status:'completed',completed_calls:2,total_calls:3,result:probe}));});
  if(/^\/runs\/.+\/reviews$/.test(pathname))return response({reviews:[],current_rater_id:'reviewer-fixture',agreement:{pairs:[]},calibration:[]});
  if(/^\/runs\/.+\/statistics$/.test(pathname))return response({models:[],pairs:[],note:'Fixture only'});
  if(pathname==='/runs'&&body)return response({id:'import-fixture',result:body.result,team_id:body.team_id});
  if(pathname==='/runs')return response({runs:[]});
  return null;
}});
const {$,context,tick,requests,byText,blobs}=h;
// Mount the actual lab in clean view containers, so callbacks are directly observable.
$('playground-view').replaceChildren();$('evaluations-view').replaceChildren();
const lab=context.__modules['lab.js'].initLab({guestMode:false,getApiBase:()=> 'http://localhost:8000',onBenchmarkEvidence:(row,run)=>applications.push({row,run}),onLatencyEvidence:(id,profile,data)=>measurements.push({id,profile,data}),onNavigate:view=>navigations.push(view)});await tick();
assert.equal($('lab-evidence-panel').hidden,true);assert.equal($('lab-advanced-review').open,true);
const prepared=await lab.prepareValidation({model:models[0],dataset,source:'decision',decisionId:'saved-decision',decisionSha256:'d'.repeat(64)});
assert.equal(prepared.status,'ready');assert.equal(prepared.model_id,models[0].id);assert.match($('validation-dataset').textContent,/version 3/);assert.match($('validation-origin').textContent,/dddddddd/);
await $('eval-teams-refresh').click();$('eval-team-scope').value='team-reader';await $('eval-team-scope').onchange();assert.equal($('validation-live').disabled,true);
$('eval-team-scope').value='team-editor';await $('eval-team-scope').onchange();assert.equal($('validation-live').disabled,false);
$('lab-judge-ids').value=models.slice(1).map(m=>m.id).join(', ');$('lab-judge-ids').oninput();assert.match($('validation-plan').textContent,/6 generation\/judge calls/);
benchData=context.__modules['assets/lab-research.js'].normalizeImportedRun({dataset,cases:dataset.cases.map((c,i)=>({...c,results:[{model:models[0].id,answer:i?'6':'4',quality_score:90,evaluation_status:'completed',success:true,evaluation:{judge_evaluations:models.slice(1).map(m=>({judge_model:m.id,quality_score:90,reasoning:'Fixture score'}))}}]}))});benchData.run_id='bench-fixture';benchData.source='Mocked backend benchmark';
await $('validation-live').click();
const posted=requests.findLast(r=>r.pathname==='/jobs').body;
assert.equal(posted.payload.dataset_id,dataset.id);assert.equal(posted.payload.team_id,'team-editor');assert.deepEqual(posted.payload.model_ids,[models[0].id]);assert.deepEqual(posted.payload.judge_model_ids,models.slice(1).map(m=>m.id));
assert.equal($('lab-evidence-panel').hidden,false);assert.match($('evidence-provenance').textContent,/version 3|v3/);assert.match($('review-statistics').textContent,/bootstrap/);
await $('evidence-apply').click();assert.equal(applications.length,1);assert.equal(applications[0].run.validation_context.decision_id,'saved-decision');

const staged=await lab.prepareMeasurement(models[0]);assert.equal(staged.status,'ready');assert.deepEqual(navigations,['playground']);assert.equal($('measure-model').value,models[0].id);assert.equal(measurements.length,0);
$('measure-prompt').value='2+2?';$('measure-samples').value='3';$('measure-concurrency').value='2';const running=$('measure-run').click();await tick();
assert.equal($('measure-progress').hidden,false);assert.equal($('measure-run').disabled,true);assert.equal(lab.hasActiveJob(),true);
assert.equal(typeof finishProbe,'function');finishProbe();await running;
assert.equal($('measure-progress').hidden,true);assert.equal(lab.hasActiveJob(),false);assert.match($('measure-results').textContent,/empirical P50 2\.00s · empirical P95 6\.00s/);
assert.equal(measurements[0].samples,3);assert.equal(measurements[0].target_qps,.5);assert.equal(requests.filter(r=>r.pathname==='/jobs/probe-fixture').length,1);
$('measure-scope-accept').checked=true;await $('measure-apply').click();const applied=measurements.at(-1);
assert.equal(applied.profile.response_samples[2].attempted,false);assert.equal(applied.profile.response_samples[2].error_code,'daily_call_limit');assert.equal(applied.profile.conditions.prompt_sha256,'c'.repeat(64));assert.equal(applied.profile.conditions.queue_excluded,false);assert.equal(applied.profile.output_tokens_per_second,undefined);

// Import adapters discard provider configuration and keep external grading labeled as imported.
$('review-import-format').value='promptfoo';const imported={config:{env:{SECRET:'do-not-copy'}},results:{results:[{provider:{id:'openrouter:'+models[0].id},testIdx:0,prompt:{raw:'2+2?'},testCase:{metadata:{reference:'4'}},response:{output:'4'},success:true,gradingResult:{score:1}}]}};
$('review-import-file').files=[{size:1200,text:async()=>JSON.stringify(imported)}];await $('review-import-file').onchange();
assert.match($('lab-review-status').textContent,/promptfoo/);await byText($('review-run-header'),'Save run to selected workspace').click();
const saved=requests.findLast(r=>r.pathname==='/runs'&&r.body).body;assert.equal(saved.team_id,'team-editor');assert.equal(saved.result.import_adapter,'promptfoo-results-v3');assert.equal(saved.result.validation_context,undefined,'An unrelated imported dataset must not inherit the previous decision validation context.');assert.ok(!JSON.stringify(saved).includes('do-not-copy'));

// A human revision preserves the original grade and creates a separate derived run.
$('review-rater').value='Human fixture reviewer';$('review-response').value='0:0';await $('review-response').onchange();$('review-score').value='80';$('review-label').value='pass';await $('review-save-local').click();await $('review-apply').click();await $('evidence-apply').click();
const revised=applications.at(-1).run;assert.equal(revised.source,'human_review');assert.equal(revised.parent_run_id,'import-fixture');assert.equal(revised.cases[0].results[0].previous_quality_score,100);assert.equal(revised.cases[0].results[0].quality_score,80);assert.equal(saved.result.cases[0].results[0].quality_score,100);

// Timing imports cannot smuggle arbitrary nested configs into a subsequent export.
const dirty={...probe,scope:{...probe.scope,headers:{Authorization:'do-not-export'}},response_samples:probe.response_samples.map(r=>({...r,request:{api_key:'do-not-export'}}))};
$('measure-import-file').files=[{size:2000,text:async()=>JSON.stringify(dirty)}];await $('measure-import-file').onchange();await $('measure-export').click();
const exported=JSON.parse(await blobs.at(-1).text());assert.ok(!JSON.stringify(exported).includes('do-not-export'));assert.equal(exported.response_samples[2].attempted,false);
h.cleanup();console.log('PASS V13 lab DOM double: exact validation handoff, dataset version/hash, editor/viewer scope, explicit judge ensemble, visible statistics/evidence, bounded timing-job progress and poll contract, actual sample provenance, Promptfoo team import and safe timing export. Network and model outputs were mocked.');

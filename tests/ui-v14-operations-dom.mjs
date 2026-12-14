/* Real V14 root/operations modules in a DOM double, with scoped API fixtures.
   These are wiring regressions, not browser layout, persistence or provider tests. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {createRootHarness} from './root-dom-harness.mjs';

const TEAM_A='team-engineering',TEAM_B='team-research';
const NOW='2026-12-12T10:00:00Z',HASH='a'.repeat(64);
const requirements={decision_approvals:2,policy_approvals:2,minimum_cases:20,maximum_run_age_days:30,minimum_quality_lower_bound:80,maximum_quality_interval_width:25,require_confidence_interval:true,allow_imported_runs:false,maximum_catalog_age_seconds:86400,max_p95_latency_seconds:null,minimum_latency_samples:100,dataset_sha256:null};
const copy=x=>JSON.parse(JSON.stringify(x));
function governance(version=1,rules=requirements){return {id:'governance-'+version,version,created_at:NOW,content_sha256:HASH,integrity_valid:true,legacy_compatibility:false,requirements:copy(rules)};}
function service(){const g=governance();return {id:'service-existing',name:'Support assistant',team_id:TEAM_A,owner:'owner-a',active_policy_id:null,publication_note:'Publication is blocked until the independent gates pass.',governance:g,governance_history:[g],policies:[{id:'policy-existing',version:1,created_at:NOW,configuration:{mode:'single'},reviews:[],gates:{valid:false,checks:[{code:'independent_policy_approvals',passed:false,message:'A further independent policy review is required.'}],decision_quorum:{approved_count:1,required:2,valid:false,objections:[]},policy_quorum:{approved_count:2,required:3,valid:false,objections:[{status:'needs_changes',note:'Inspect the dataset.'}]},evidence_assessment:{models:[{model_id:'fixture/model',n:40,mean_quality:92,quality_interval:{low:81.5,high:97.1},latency_n:120,p95_latency_seconds:2.4}]}}}]};}

async function rig(extra={}){
  const state={services:[service()],rules:[],auditValid:true,unmocked:[],override:null};
  const teams=[{id:TEAM_A,name:'Engineering',role:'owner'},{id:TEAM_B,name:'Research',role:'reviewer'}];
  const h=await createRootHarness({guestMode:false,...extra,fetchOverride:async args=>{
    const {pathname,body,response,url}=args,scope=new URL(url,'http://localhost:8000').searchParams.get('team_id');
    if(state.override){const handled=await state.override(args);if(handled)return handled;}
    if(pathname==='/teams')return response({teams});
    if(pathname==='/teams/'+TEAM_A||pathname==='/teams/'+TEAM_B){const team=teams.find(t=>pathname.endsWith(t.id));return response({team,members:[{user_id:'owner-a',username:'Alex',role:'owner'},{user_id:'editor-a',username:'Sam',role:'editor'},{user_id:'reviewer-a',username:'Rae',role:'reviewer'}]});}
    if(pathname==='/datasets')return response([]);
    if(pathname==='/decisions')return response({decisions:[]});
    if(pathname==='/runs')return response({runs:[]});
    if(pathname==='/services'&&!body)return response({services:state.services.filter(s=>s.team_id===scope)});
    if(pathname==='/services'&&body){const g=governance(1,body.governance),s={id:'service-created',name:body.name,team_id:body.team_id,owner:body.owner_user_id||'owner-a',active_policy_id:null,publication_note:'No approved policy yet.',governance:g,governance_history:[g],policies:[]};state.services.push(s);return response(copy(s),201);}
    const found=pathname.match(/^\/services\/([^/]+)(?:\/(.*))?$/);
    if(found){const s=state.services.find(item=>item.id===found[1]);if(!s)return response({detail:'Service not found.'},404);
      if(!found[2])return response(copy(s));
      if(found[2]==='governance'){const g=governance(s.governance.version+1,body.requirements);s.governance=g;s.governance_history.unshift(g);return response(copy(s));}
      if(found[2]==='policies/policy-existing/activate')return response({detail:'The independent review quorum is incomplete.'},409);
    }
    if(pathname==='/operations/status')return response({version:'15.0',scope:{team_id:scope,authenticated:true},checked_at:NOW,production_certified:false,checks:[{code:'identity',status:'configured',message:'Signed-in account roles are enforced.'},{code:'storage',status:'needs_verification',message:'Restore and durability still require an operator test.'},{code:'audit',status:'verified',message:'Scoped stored audit linkage verified.'}],counts:{decisions:3,runs:2,observations:5,services:1},audit:{valid:true},quota:{remaining_calls:10}});
    if(pathname==='/audit/verify')return response({valid:state.auditValid,event_count:3,head_sha256:HASH,issues:state.auditValid?[]:[{code:'broken_previous_hash',index:2}]});
    if(pathname==='/audit/export')return response({schema:'constraint-audit-export/v1',scope:{team_id:scope},events:[{action:'service.created',sequence:1}],checkpoint:{event_count:1,head_sha256:HASH,exported_at:NOW}});
    if(pathname==='/monitor/rules'&&!body)return response({rules:state.rules});
    if(pathname==='/monitor/rules'&&body){const rule={...copy(body),id:'rule-'+(state.rules.length+1)};state.rules.push(rule);return response(rule,201);}
    if(pathname==='/monitor/alerts')return response({alerts:[{id:'recovered-alert',model_id:'fixture/model',state:'recovered',created_at:NOW,details:{rule_name:'Prior spend episode',recent:90},resolution:{observed_spend_usd:90,reason:'Below threshold'}}]});
    if(pathname==='/monitor/schedules')return response({schedules:[],runtime_enabled:false});
    if(pathname==='/monitor/status')return response({summary:{enabled_rules:2,alerting_groups:0,insufficient_groups:1,enabled_schedules:0,failed_schedules:0},observations:{last_observed_at:NOW},states:[{rule_id:'fixture-rule',status:'insufficient_evidence',details:{known_cost_observations:2,unknown_cost_observations:1}}]});
    if(pathname==='/integrations/tokens')return response({tokens:[]});
    // Public startup evidence is unrelated to private governance; fixture has no associations.
    if(pathname==='/evidence/library')return response({payloads:[],sources:[]});
    if(['/data/livebench-evidence.json','/data/aider-evidence.json','/data/publisher-cohort.json'].includes(pathname))return response({records:[]});
    if(['/health','/models'].includes(pathname))return null;
    state.unmocked.push(pathname);return response({detail:'Unmocked fixture request: '+pathname},500);
  }});
  h.state=state;return h;
}

async function enter(h){await h.document.querySelector('[data-view="decisions"]').click();await h.tick();}
async function tab(h,key){await h.$('operation-tab-'+key).click();await h.tick();}
async function scope(h,value){h.change('operations-scope',value);await h.tick();}
function last(h,path){return h.requests.findLast(r=>r.pathname===path);}
function button(h,label,host=h.$('operation-body')){const b=h.byText(host,label);assert.ok(b,'Missing action: '+label);return b;}

test('Guest Continue local decision work actually reveals the records pane without private requests',async t=>{
  const h=await createRootHarness({guestMode:true});t.after(()=>h.cleanup());await enter(h);
  for(const pane of ['overview','services','monitor','integrations']){
    await tab(h,pane);assert.equal(h.$('decision-records-pane').hidden,true);assert.equal(h.$('operations').hidden,false);
    assert.match(h.$('operation-body').textContent,/Guests can calculate, import measurements, validate supplied answers/);
    await button(h,'Continue local decision work').click();
    assert.equal(h.$('decision-records-pane').hidden,false);assert.equal(h.$('operations').hidden,true);
    assert.equal(h.$('operation-tab-records').getAttribute('aria-selected'),'true');assert.equal(h.$('operation-tab-records').tabIndex,0);
    assert.equal(h.$('operation-tab-'+pane).getAttribute('aria-selected'),'false');
    assert.equal(h.document.querySelector('.review-capture-fields').hidden,false);
  }
  assert.equal(h.requests.some(r=>/^\/(teams|services|monitor|integrations|operations|audit)/.test(r.pathname)),false);
});

test('Authenticated decision, operations and evaluation scopes follow the same authorized workspace',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await enter(h);
  assert.ok(h.$('decision-scope').options.some(o=>o.value===TEAM_A));
  h.change('decision-scope',TEAM_A);await h.tick();
  assert.equal(h.$('operations-scope').value,TEAM_A);assert.equal(h.$('eval-team-scope').value,TEAM_A);
  await tab(h,'overview');assert.equal(last(h,'/operations/status').search,'?team_id='+TEAM_A);
  await scope(h,TEAM_B);assert.equal(h.$('decision-scope').value,TEAM_B);assert.equal(h.$('eval-team-scope').value,TEAM_B);
  assert.equal(last(h,'/operations/status').search,'?team_id='+TEAM_B);assert.equal(last(h,'/decisions').search,'?team_id='+TEAM_B);
  await tab(h,'services');assert.equal(button(h,'Create team service').disabled,true);assert.equal(h.$('service-name').disabled,true);
  assert.match(h.$('operation-body').textContent,/Service creation requires a team owner or editor/);
  await tab(h,'overview');
  h.document.dispatchEvent(new h.context.CustomEvent('constraint-workspace-change',{detail:{team_id:'not-a-member',source:'fixture'}}));await h.tick();
  assert.equal(h.$('operations-scope').value,TEAM_B);assert.equal(h.$('decision-scope').value,TEAM_B);assert.equal(h.$('eval-team-scope').value,TEAM_B);
  await scope(h,'');assert.equal(h.$('decision-scope').value,'private');assert.equal(h.$('eval-team-scope').value,'');assert.equal(last(h,'/operations/status').search,'');
  assert.deepEqual(h.state.unmocked,[]);
});

test('A delayed operation load follows the latest authorized shared workspace without leaving stale content',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await enter(h);await scope(h,TEAM_A);
  let resolveFirst;
  h.state.override=({pathname,url,response})=>{
    if(pathname!=='/operations/status')return null;
    const team=new URL(url,'http://localhost:8000').searchParams.get('team_id');
    if(team===TEAM_A)return new Promise(resolve=>{resolveFirst=()=>resolve(response({checks:[{code:'scope_fixture',status:'observed',message:'Engineering-only fixture record.'}]}));});
    return response({checks:[{code:'scope_fixture',status:'observed',message:'Research-only fixture record.'}]});
  };
  await h.$('operation-tab-overview').click();assert.equal(h.$('operations').getAttribute('aria-busy'),'true');assert.equal(h.$('operations-scope').disabled,true);
  h.change('eval-team-scope',TEAM_B);await h.tick();assert.equal(h.$('operations-scope').value,TEAM_A,'In-flight rendering keeps its old scope until it completes.');
  // An unrelated stale scope event must not discard the valid pending team.
  h.document.dispatchEvent(new h.context.CustomEvent('constraint-workspace-change',{detail:{team_id:'not-a-member',source:'fixture'}}));
  assert.equal(typeof resolveFirst,'function');resolveFirst();await h.tick();
  assert.equal(h.$('operations-scope').value,TEAM_B);assert.equal(h.$('decision-scope').value,TEAM_B);assert.equal(h.$('eval-team-scope').value,TEAM_B);
  assert.equal(last(h,'/operations/status').search,'?team_id='+TEAM_B);assert.match(h.$('operation-body').textContent,/Research-only fixture record/);assert.doesNotMatch(h.$('operation-body').textContent,/Engineering-only fixture record/);
  assert.equal(h.$('operations').getAttribute('aria-busy'),null);assert.equal(h.$('operations-scope').disabled,false);assert.deepEqual(h.state.unmocked,[]);
});

test('Service governance create/revise payloads, API field ranges and independent quorum render',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await enter(h);await scope(h,TEAM_A);await tab(h,'services');
  const {$,input,change,tick}=h;
  for(const [key,min,max]of [['minimum_cases',1,2000],['maximum_catalog_age_seconds',300,86400],['minimum_latency_samples',2,2000],['max_p95_latency_seconds',.001,86400]]){
    assert.equal(Number($('new-governance-'+key).min),min,key+' minimum');assert.equal(Number($('new-governance-'+key).max),max,key+' maximum');
  }
  assert.equal($('new-governance-decision_approvals').value,'2');assert.equal($('new-governance-policy_approvals').value,'2');
  input('service-name','Customer support');change('service-owner','editor-a');input('new-governance-minimum_cases',40);input('new-governance-policy_approvals',3);input('new-governance-max_p95_latency_seconds',2.5);input('new-governance-dataset_sha256','d'.repeat(64));
  await button(h,'Create team service').click();await tick();
  const created=h.requests.findLast(r=>r.pathname==='/services'&&r.body).body;
  assert.equal(created.team_id,TEAM_A);assert.equal(created.owner_user_id,'editor-a');assert.equal(created.name,'Customer support');
  assert.deepEqual(created.governance,{...requirements,minimum_cases:40,policy_approvals:3,max_p95_latency_seconds:2.5,dataset_sha256:'d'.repeat(64)});
  assert.equal($('service-choice').value,'service-created');assert.ok($('service-governance'));assert.match($('service-governance').textContent,/v1/);
  const before=h.requests.filter(r=>r.pathname==='/services/service-created/governance').length;
  await button(h,'Save governance revision').click();assert.match($('operations-status').textContent,/Explain the governance change/);
  assert.equal(h.requests.filter(r=>r.pathname==='/services/service-created/governance').length,before);
  input('service-governance-minimum_cases',60);input('governance-note','Expand the representative set before another release.');
  await button(h,'Save governance revision').click();await tick();
  const revision=last(h,'/services/service-created/governance').body;
  assert.equal(revision.note,'Expand the representative set before another release.');assert.equal(revision.requirements.minimum_cases,60);assert.equal(revision.requirements.policy_approvals,3);
  assert.match($('service-governance').textContent,/v2/);assert.match($('operations-status').textContent,/New governance version saved/);
  change('service-choice','service-existing');await tick();
  const quorum=$('operation-body').querySelector('.review-quorum');assert.ok(quorum);
  assert.match(quorum.textContent,/Decision review: 1 \/ 2 independent approvals/);assert.match(quorum.textContent,/Policy review: 2 \/ 3 independent approvals/);assert.match(quorum.textContent,/1 active objection/);
  assert.match(quorum.textContent,/fixture\/model/);assert.match(quorum.textContent,/81\.5–97\.1/);assert.match(quorum.textContent,/120/);
  assert.equal(button(h,'Activate approved publication').disabled,true);
  const activationPath='/services/service-existing/policies/policy-existing/activate';
  await button(h,'Activate approved publication').click();assert.equal(h.requests.some(r=>r.pathname===activationPath),false);
  // Even a previously valid client view must surface a current server rejection.
  h.state.services[0].policies[0].gates.valid=true;change('service-choice','service-existing');await tick();
  assert.equal(button(h,'Activate approved publication').disabled,false);
  await button(h,'Activate approved publication').click();assert.match($('operations-status').textContent,/independent review quorum is incomplete/);
  assert.equal(h.state.services[0].active_policy_id,null);assert.deepEqual(h.state.unmocked,[]);
});

test('Workspace readiness, audit verification failure and scoped archive download use actual handlers',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await enter(h);await scope(h,TEAM_A);
  let resolveStatus;h.state.override=({pathname,response})=>pathname==='/operations/status'?new Promise(resolve=>{resolveStatus=()=>resolve(response({checks:[{code:'storage',status:'needs_verification',message:'Restore and durability still require an operator test.'}],counts:{decisions:3},audit:{valid:true}}));}):null;
  await h.$('operation-tab-overview').click();assert.equal(h.$('operations').getAttribute('aria-busy'),'true');assert.match(h.$('operation-body').textContent,/Loading workspace records/);
  assert.equal(typeof resolveStatus,'function');resolveStatus();await h.tick();h.state.override=null;
  assert.equal(h.$('operations').getAttribute('aria-busy'),null);assert.match(h.$('operation-body').textContent,/does not certify durability/);assert.match(h.$('operation-body').textContent,/Restore and durability/);
  await button(h,'Verify audit trail').click();assert.equal(last(h,'/audit/verify').search,'?team_id='+TEAM_A);assert.match(h.$('audit-integrity').textContent,/Verified · 3 events/);assert.match(h.$('audit-integrity').textContent,new RegExp(HASH));
  h.state.auditValid=false;await button(h,'Verify audit trail').click();assert.match(h.$('audit-integrity').textContent,/Verification failed/);assert.match(h.$('audit-integrity').textContent,/broken_previous_hash/);
  await button(h,'Export audit checkpoint').click();assert.equal(last(h,'/audit/export').search,'?team_id='+TEAM_A);
  const archive=JSON.parse(await h.blobs.at(-1).text());assert.equal(archive.scope.team_id,TEAM_A);assert.equal(archive.checkpoint.head_sha256,HASH);assert.equal(archive.events[0].action,'service.created');
  assert.match(h.$('operations-status').textContent,/Scoped audit archive and checkpoint exported/);assert.deepEqual(h.state.unmocked,[]);
});

test('Cumulative monthly/24-hour spend rules force absolute thresholds and retain unknown-charge guidance',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await enter(h);await scope(h,TEAM_A);await tab(h,'monitor');
  const {$,change,input,tick}=h;
  assert.equal(last(h,'/monitor/status').search,'?team_id='+TEAM_A);assert.equal(last(h,'/monitor/alerts').search,'?team_id='+TEAM_A+'&include_resolved=true');
  assert.match($('operation-body').textContent,/Insufficient evidence groups1/);assert.match($('operation-body').textContent,/Background scheduler is off/);assert.match($('operation-body').textContent,/Recovery:/);
  assert.equal(h.byText($('operation-body'),'Acknowledge'),undefined,'Recovered episodes must not request acknowledgement.');
  change('rule-metric','cumulative_cost_usd');assert.equal($('rule-direction').value,'above');assert.equal($('rule-direction').disabled,true);assert.equal($('rule-period').parentNode.hidden,false);assert.equal($('rule-minimum_samples').parentNode.hidden,true);
  assert.match($('operation-body').textContent,/Unknown or unreported charges are not assumed to be zero/);
  input('rule-name','Monthly observed spend');input('rule-threshold',150.5);await button(h,'Save enabled rule').click();await tick();
  let rule=h.requests.findLast(r=>r.pathname==='/monitor/rules'&&r.body).body;
  assert.equal(rule.team_id,TEAM_A);assert.equal(rule.metric,'cumulative_cost_usd');assert.equal(rule.direction,'above');assert.equal(rule.period,'calendar_month');assert.equal(rule.threshold,150.5);assert.equal(rule.enabled,true);
  change('rule-metric','cumulative_cost_usd');change('rule-period','rolling_24h');input('rule-name','Daily spend episode');input('rule-threshold',10);await button(h,'Save enabled rule').click();await tick();
  rule=h.requests.findLast(r=>r.pathname==='/monitor/rules'&&r.body).body;assert.equal(rule.period,'rolling_24h');assert.equal(rule.direction,'above');assert.equal(rule.threshold,10);
  await button(h,'Record or inspect observations').click();assert.equal($('decision-records-pane').hidden,false);assert.equal($('operations').hidden,true);assert.equal(h.document.querySelector('.review-monitor').open,true);
  assert.equal(h.requests.some(r=>['/jobs','/compare','/guest/compare'].includes(r.pathname)),false);assert.deepEqual(h.state.unmocked,[]);
});

/* Actual root/review modules with a DOM double and authenticated API fixtures.
   Client permissions guide interaction; server authorization remains authoritative. */
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {createRootHarness} from './root-dom-harness.mjs';

const SELF='account-self';
async function rig(){
  let h;
  const state={teams:['viewer','reviewer','editor','owner'].map(role=>({id:'team-'+role,name:role+' workspace',role})),records:[],unmocked:[],override:null};
  const realm=value=>h?vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(value))+')',h.context):value;
  h=await createRootHarness({guestMode:false,accountId:SELF,fetchOverride:async args=>{
    const {pathname,url,body,response}=args,scope=new URL(url,'http://localhost:8000').searchParams.get('team_id');
    if(state.override){const handled=await state.override({...args,realm});if(handled)return handled;}
    if(pathname==='/teams'&&!body)return response({teams:state.teams});
    if(pathname==='/teams'&&body){const team={id:'team-created',name:body.name,role:'owner'};state.teams.push(team);return response(team,201);}
    const teamMatch=pathname.match(/^\/teams\/([^/]+)(?:\/(.*))?$/);
    if(teamMatch){const team=state.teams.find(t=>t.id===teamMatch[1]);if(!team)return response({detail:'No membership.'},404);if(teamMatch[2])return response({status:'updated'});return response({team,members:[{user_id:SELF,username:'Me',role:team.role},{user_id:'other-author',username:'Another owner',role:'owner'},{user_id:'another-editor',username:'Editor',role:'editor'}]});}
    if(pathname==='/decisions'&&!body)return response(realm({decisions:state.records.filter(r=>r.team_id===(scope||null))}));
    if(pathname==='/decisions'&&body){const parent=state.records.find(r=>r.id===body.parent_id),record={id:'saved-'+state.records.length,title:body.title,service:body.service,owner:SELF,team_id:body.team_id,version:(parent?.version||0)+1,created_at:'2026-12-12T12:00:00Z',snapshot:body.snapshot,comments:[],approvals:[]};state.records.push(record);return response(realm(record),201);}
    const match=pathname.match(/^\/decisions\/([^/]+)(?:\/(.*))?$/);
    if(match){const record=state.records.find(r=>r.id===match[1]);if(!record)return response({detail:'Missing decision.'},404);if(match[2]==='comments'){record.comments.push({author:SELF,text:body.text,created_at:'2026-12-12T12:00:00Z'});return response(realm(record));}if(match[2]==='approvals')return response({detail:'Your current server role no longer allows this review.'},403);return response(realm(record));}
    // Public startup evidence is unrelated to private governance; fixture has no associations.
    if(pathname==='/evidence/library')return response({payloads:[],sources:[]});
    if(['/data/livebench-evidence.json','/data/aider-evidence.json','/data/publisher-cohort.json'].includes(pathname))return response({records:[]});
    if(['/health','/models'].includes(pathname))return null;
    if(pathname==='/datasets')return response([]);
    state.unmocked.push(pathname);return response({detail:'Unmocked request '+pathname},500);
  }});
  const envelope=await vm.runInContext('__modules["assets/decision-artifact.js"].createDecision({models:[],constraints:{budget:100,minQuality:80,maxLatency:5,requiredContext:32000,requiresOpenWeights:false},workload:{inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200},weights:{quality:.4,cost:.3,latency:.3}})',h.context);
  for(const team of state.teams)for(const own of [true,false])state.records.push({id:team.id+'-'+(own?'self':'other'),title:team.id+' '+(own?'own':'independent')+' record',service:'Fixture',owner:own?SELF:'other-author',team_id:team.id,version:1,created_at:'2026-12-12T12:00:00Z',snapshot:envelope,comments:[],approvals:[]});
  state.records.push({id:'private-own',title:'Private own record',owner:SELF,team_id:null,version:1,created_at:'2026-12-12T12:00:00Z',snapshot:envelope,comments:[],approvals:[]});
  h.state=state;h.realm=realm;
  await h.document.querySelector('[data-view="decisions"]').click();await h.tick();return h;
}
function button(h,text,host=h.$('decision-records-pane')){const b=h.byText(host,text);assert.ok(b,'Missing '+text);return b;}
async function scope(h,value){h.change('decision-scope',value);await h.tick();}
async function open(h,id){const title=h.state.records.find(r=>r.id===id).title,b=h.document.querySelectorAll('.review-record').find(b=>b.textContent.includes(title));assert.ok(b,'Missing record '+id);await b.click();await h.tick();assert.match(h.document.querySelector('.review-detail').textContent,/HASH VERIFIED/);}

test('Team roles govern capture, revisions, comments, independent approvals and membership controls',async t=>{
  const h=await rig();t.after(()=>h.cleanup());
  assert.equal(h.$('decision-scope').value,'private');assert.equal(button(h,'Capture current decision').disabled,false);
  for(const role of ['viewer','reviewer','editor','owner']){
    const team='team-'+role;await scope(h,team);const canWrite=['owner','editor'].includes(role),canComment=role!=='viewer',canReview=['owner','reviewer'].includes(role);
    assert.equal(button(h,'Capture current decision').disabled,!canWrite,role+' capture');assert.equal(button(h,'Add existing member').disabled,role!=='owner');assert.equal(h.$('team-member').disabled,role!=='owner');assert.equal(h.$('team-role').disabled,role!=='owner');
    for(const b of h.document.querySelectorAll('.review-member button'))assert.equal(b.disabled,role!=='owner',role+' membership removal');
    await open(h,team+'-other');assert.equal(button(h,'Save current analysis as next version').disabled,!canWrite);assert.equal(button(h,'Add comment').disabled,!canComment);assert.equal(h.$('decision-comment').disabled,!canComment);
    for(const label of ['Approve','Request changes','Reject'])assert.equal(button(h,label).disabled,!canReview,role+' '+label);
    if(role==='viewer'){
      const before=h.requests.filter(r=>r.body).length;await button(h,'Capture current decision').onclick();await button(h,'Add comment').onclick();await button(h,'Approve').onclick();await button(h,'Add existing member').onclick();
      assert.equal(h.requests.filter(r=>r.body).length,before,'Disabled-handler guards must also prevent accidental programmatic writes.');
    }
    await open(h,team+'-self');for(const label of ['Approve','Request changes','Reject'])assert.equal(button(h,label).disabled,true,'A '+role+' cannot review their own version.');
  }
  await scope(h,'local');const before=h.requests.filter(r=>r.pathname==='/decisions'&&r.body).length;
  assert.equal(button(h,'Capture current decision').disabled,false);await button(h,'Capture current decision').click();assert.match(h.document.querySelector('.review-detail').textContent,/LOCAL RECORD · HASH VERIFIED/);
  assert.equal(h.requests.filter(r=>r.pathname==='/decisions'&&r.body).length,before,'Local capture must not become a team write.');assert.deepEqual(h.state.unmocked,[]);
});

test('Permitted writes stay scoped and a current server authorization denial is visible',async t=>{
  const h=await rig();t.after(()=>h.cleanup());await scope(h,'team-editor');await open(h,'team-editor-other');
  h.input('decision-comment','The source and dataset are attributable.');await button(h,'Add comment').click();
  const comment=h.requests.findLast(r=>r.pathname.endsWith('/comments'));assert.equal(comment.pathname,'/decisions/team-editor-other/comments');assert.equal(comment.body.text,'The source and dataset are attributable.');
  await button(h,'Save current analysis as next version').click();
  const saved=h.requests.findLast(r=>r.pathname==='/decisions'&&r.body);assert.equal(saved.body.team_id,'team-editor');assert.equal(saved.body.parent_id,'team-editor-other');assert.match(h.document.querySelector('.review-detail').textContent,/HASH VERIFIED/);
  await scope(h,'team-reviewer');await open(h,'team-reviewer-other');h.input('decision-comment','Reviewed independently.');await button(h,'Approve').click();
  assert.match(h.$('review-status').textContent,/current server role no longer allows/);assert.equal(h.$('review-status').classList.contains('error'),true);assert.equal(h.state.records.find(r=>r.id==='team-reviewer-other').approvals.length,0);
  await scope(h,'team-owner');h.input('team-member','new-editor');h.change('team-role','editor');await button(h,'Add existing member').click();
  const added=h.requests.findLast(r=>r.pathname.endsWith('/members'));assert.equal(added.pathname,'/teams/team-owner/members');assert.deepEqual(added.body,{username:'new-editor',role:'editor'});
  assert.deepEqual(h.state.unmocked,[]);
});

test('Queued authorized scope drains after the current request, without re-entering Decisions',async t=>{
  const h=await rig();t.after(()=>h.cleanup());let resolveLoad;
  h.state.override=({pathname,url,response,realm})=>pathname==='/decisions'&&new URL(url,'http://localhost:8000').searchParams.get('team_id')==='team-editor'?new Promise(resolve=>{resolveLoad=()=>resolve(response(realm({decisions:h.state.records.filter(r=>r.team_id==='team-editor')})));}):null;
  h.change('decision-scope','team-editor');assert.equal(h.$('decision-scope').disabled,true);assert.equal(h.$('decisions-view').getAttribute('aria-busy'),'true');
  h.document.dispatchEvent(new h.context.CustomEvent('constraint-workspace-change',{detail:{team_id:'team-owner',source:'evaluations'}}));
  for(const bad of ['not-a-member',{team:'team-viewer'},undefined])h.document.dispatchEvent(new h.context.CustomEvent('constraint-workspace-change',{detail:{team_id:bad,source:'fixture'}}));
  assert.equal(typeof resolveLoad,'function');resolveLoad();await h.tick();await h.tick();
  assert.equal(h.$('decision-scope').value,'team-owner');assert.equal(h.$('decision-scope').disabled,false);assert.equal(h.$('decisions-view').getAttribute('aria-busy'),null);
  const titles=h.document.querySelectorAll('.review-record').map(b=>b.textContent);assert.equal(titles.length,2);assert.ok(titles.every(s=>s.includes('team-owner')));assert.equal(button(h,'Add existing member').disabled,false);
  assert.equal(h.requests.findLast(r=>r.pathname==='/decisions').search,'?team_id=team-owner');assert.deepEqual(h.state.unmocked,[]);
});

test('A newly created team emits the actual verified workspace and refreshes peer scopes',async t=>{
  const h=await rig();t.after(()=>h.cleanup());const events=[];h.document.addEventListener('constraint-workspace-change',e=>{if(e.detail?.source==='decisions')events.push(e.detail);});
  h.input('team-name','New service owners');await button(h,'Create team').click();await h.tick();
  assert.equal(h.$('decision-scope').value,'team-created');assert.equal(h.$('operations-scope').value,'team-created');assert.equal(h.$('eval-team-scope').value,'team-created');assert.equal(events.at(-1).team_id,'team-created');assert.equal(button(h,'Add existing member').disabled,false);
  assert.deepEqual(h.state.unmocked,[]);
});

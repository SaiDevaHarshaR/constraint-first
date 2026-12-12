import assert from 'node:assert/strict';
import {createRootHarness} from './root-dom-harness.mjs';

const STAMP='2026-12-12T10:00:00Z',baselines=[],rules=[];
const h=await createRootHarness({guestMode:false,accountId:'fixture-owner',fetchOverride:({pathname,body,response})=>{
  if(pathname==='/teams')return response({teams:[]});
  if(pathname==='/decisions')return response({decisions:[]});
  if(pathname==='/runs')return response({runs:[]});
  if(pathname==='/datasets')return response([]);
  if(pathname==='/monitor/rules'){if(body)rules.push({...body,id:'rule-fixed'});return response(body?rules.at(-1):{rules});}
  if(pathname==='/monitor/alerts')return response({alerts:[]});
  if(pathname==='/monitor/schedules')return response({schedules:[],runtime_enabled:false});
  if(pathname==='/monitor/status')return response({summary:{enabled_rules:rules.length,stale_groups:1},baselines,observations:{last_observed_at:STAMP},states:[]});
  if(pathname==='/monitor/series')return response({series:[{model_id:'fixture/pinned-model',source:'fixture-service-v1',quality_scale:null,metrics:{latency_seconds:{n:8,mean:2.5,last_observed_at:STAMP}}}]});
  if(pathname==='/monitor/baselines'&&body){const b={id:'baseline-fixed',name:body.name,integrity_valid:true,content_sha256:'a'.repeat(64),created_at:STAMP,evidence:{model_id:body.model_id,source:body.source,metric:body.metric,quality_scale:body.quality_scale,n:body.sample_size,mean:2.5,first_observed_at:STAMP,last_observed_at:STAMP}};baselines.push(b);return response(b,201);}
  if(pathname==='/monitor/evaluate')return response({evaluated_rules:rules.length});
  if(pathname==='/integrations/tokens')return response({tokens:[]});
  if(pathname==='/integrations/receipts')return response({receipts:[{id:'receipt-fixture',created_at:STAMP,batch_sha256:'b'.repeat(64),receipt:{format:'otlp_json_traces',accepted:5,created:4,duplicates:1,atomic:true,source_prefix:'fixture-service-v1'}}]});
  return null;
}});
const {$,byText,input,change,tick,requests}=h;
await h.document.querySelector('[data-view="decisions"]').click();await tick();await $('operation-tab-monitor').click();await tick();
assert.match($('operation-body').textContent,/Stale evidence groups1/);
await byText($('operation-body'),'Load observed measurement series').click();await tick();
assert.equal($('monitor-baseline-series').disabled,false);change('monitor-baseline-series','0');input('monitor-baseline-name','Reviewed latency baseline');
assert.equal($('monitor-baseline-samples').value,'8');await byText($('operation-body'),'Freeze selected baseline').click();await tick();
const saved=requests.findLast(r=>r.pathname==='/monitor/baselines').body;assert.deepEqual(saved,{name:'Reviewed latency baseline',team_id:null,model_id:'fixture/pinned-model',source:'fixture-service-v1',metric:'latency_seconds',quality_scale:null,sample_size:8});
assert.match($('monitor-baseline-history').textContent,/Verified stored hash/);
change('rule-baseline','baseline-fixed');assert.equal($('rule-model_id').value,'fixture/pinned-model');assert.equal($('rule-source').value,'fixture-service-v1');assert.equal($('rule-metric').value,'latency_seconds');
input('rule-name','Latency regression');input('rule-max-age','60');await byText($('operation-body'),'Save enabled rule').click();await tick();
assert.equal(rules[0].baseline_id,'baseline-fixed');assert.equal(rules[0].max_observation_age_minutes,60);assert.equal(rules[0].source,'fixture-service-v1');
await byText($('operation-body'),'Evaluate rules now').click();await tick();assert.ok(requests.some(r=>r.pathname==='/monitor/evaluate'));assert.match($('operations-status').textContent,/No model calls/);
await byText($('operation-body'),'Connect measured telemetry').click();await tick();assert.equal($('operation-tab-integrations').getAttribute('aria-selected'),'true');
assert.match($('integration-receipts').textContent,/OTLP|OpenTelemetry/);await byText($('operation-body'),'Inspect ingestion receipts').click();await tick();
assert.match($('integration-receipts').textContent,/otlp_json_traces/);assert.match($('integration-receipts').textContent,/4 \/ 1/);assert.match($('integration-receipts').textContent,/receipt-fixture/);
assert.equal(requests.some(r=>['/jobs','/compare','/integration/observations','/integration/otlp/v1/traces'].includes(r.pathname)),false);
h.cleanup();
console.log('PASS V15 monitoring DOM: actual-series selection, immutable baseline capture payload, fixed-baseline rule and freshness gate, explicit rule evaluation, OTLP receipt inspection; no telemetry or inference sent automatically.');

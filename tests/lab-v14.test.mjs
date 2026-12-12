import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeImportedRun,evaluationEvidenceSummary,latencyProfileFromProbe} from '../assets/lab-research.js';
const model='fixture/exact-endpoint:free';
const dataset={id:'fixture-set',version:4,content_sha256:'a'.repeat(64),name:'Explicit supplied evidence',cases:[{prompt:'2+2?',reference:'4',grading:'exact'},{prompt:'3+3?',reference:'6',grading:'exact'},{prompt:'4+4?',reference:'8',grading:'exact'}]};
function complete(extra={}){return normalizeImportedRun({dataset,responses:dataset.cases.map((c,i)=>({case_index:i,model_id:model,answer:c.reference})),...extra});}
test('Import time and a generic created_at cannot become actual measurement time',()=>{
 const run=complete({created_at:'2026-12-12T00:00:00Z'}),e=evaluationEvidenceSummary(run,model);
 assert.equal(e.date,null);assert.equal(e.observed_at,null);assert.equal(e.measurement_observed_at,null);assert.equal(e.source_verified,false);
 assert.match(e.notes.join(' '),/import\/review time is not substituted/);
});
test('Explicit observed time, exact endpoint, dataset identity and Wilson uncertainty survive application summary',()=>{
 const e=evaluationEvidenceSummary(complete({measurement_observed_at:'2026-12-01T10:00:00Z',measurement_source:'User run reference'}),model);
 assert.equal(e.can_apply,true);assert.equal(e.model_id,model);assert.equal(e.date,'2026-12-01');assert.equal(e.n,3);assert.equal(e.confidence_level,.95);assert.ok(e.ci_low<100);assert.ok(e.ci_high<=100);assert.match(e.ci_method,/Wilson/);assert.equal(e.dataset_sha256,dataset.content_sha256);assert.equal(e.source,'User run reference');assert.equal(e.source_verified,false);
});
test('Missing and failed cases cannot become zero grades or complete evidence',()=>{
 const run=normalizeImportedRun({dataset,responses:[{case_index:0,model_id:model,answer:'4'},{case_index:1,model_id:model,answer:'',success:false}]}),e=evaluationEvidenceSummary(run,model);
 assert.equal(e.completed,1);assert.equal(e.successful,1);assert.equal(e.failed,1);assert.equal(e.missing,1);assert.equal(e.mean_quality,100);assert.equal(e.complete,false);assert.equal(e.can_apply,false);assert.equal(e.n,1);
});
test('Mixed or subjective grades use a descriptive mean interval instead of a binomial accuracy interval',()=>{
 const run={source:'human_review',created_at:'2026-12-12T00:00:00Z',measurement_observed_at:'2026-12-02T03:00:00Z',cases:[80,90,95].map((score,i)=>({prompt:'Task '+i,reference:'Reference',grading:'human',results:[{requested_model:model,success:true,quality_score:score,evaluation_status:'completed',evaluation:{method:'human'}}]}))};
 const e=evaluationEvidenceSummary(run,model);assert.equal(e.exact_only,false);assert.equal(e.date,'2026-12-02');assert.match(e.ci_method,/bootstrap/);assert.equal(e.n,3);assert.equal(e.can_apply,true);assert.equal(e.source_verified,false);
});
test('One subjective grade has no invented confidence interval and fictional exercises cannot be applied',()=>{
 const run={fixture:true,source:'human_review',cases:[{grading:'human',results:[{requested_model:model,success:true,quality_score:95,evaluation_status:'completed'}]}]},e=evaluationEvidenceSummary(run,model);
 assert.equal(e.ci_low,null);assert.equal(e.confidence_level,null);assert.equal(e.can_apply,false);
});
test('A different or changing model cannot inherit complete grades from another endpoint',()=>{
 assert.equal(evaluationEvidenceSummary(complete(),'fixture/other:free').can_apply,false);
 for(const id of ['openrouter/free','openrouter/auto']){const router=normalizeImportedRun({dataset,responses:dataset.cases.map((c,i)=>({case_index:i,model_id:id,answer:c.reference}))});assert.equal(evaluationEvidenceSummary(router,id).can_apply,false);}
});
test('Probe application records its method and requested identity without inventing effective identity',()=>{
 const scope={avgResponseTokens:10,promptP50Tokens:20,promptP95Tokens:20,peakQps:.5,concurrentUsers:1};
 const probe={schema:'constraint-latency-probe/v1',model_id:model,observed_at:'2026-12-01T10:00:00Z',source:'Supplied observations',load:{target_qps:.5,concurrency_cap:1},response_samples:[{success:true,latency_seconds:2,input_tokens:20,output_tokens:10}]};
 const profile=latencyProfileFromProbe(probe,{acceptedScope:scope});assert.equal(profile.model_id,model);assert.match(profile.method,/end-to-end/);assert.equal(profile.response_samples[0].requested_model,model);assert.equal(profile.response_samples[0].effective_model,null);
 assert.throws(()=>latencyProfileFromProbe({...probe,response_samples:[{...probe.response_samples[0],requested_model:'fixture/other:free'}]},{acceptedScope:scope}),/different requested endpoint/);
});

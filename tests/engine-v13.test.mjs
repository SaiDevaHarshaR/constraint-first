import test from 'node:test';
import assert from 'node:assert/strict';
import {runCalculator,validateModel,calculateLatency,validateConstraints,validateWorkload} from '../engine/index.js';
import {latencyBreakdown,objectiveAblation,constraintGapAnalysis,metricIntervals} from '../engine/insights.js';
import {sampleQuantile,summarizeLatencyProfile,empiricalLatencyStatus,queueLatencyScenario,bootstrapLatencyInterval,profileErrors} from '../engine/latency.js';
import {optimizePortfolio} from '../engine/portfolio.js';
import {createEngineRunner} from '../engine/job.js';
import {EngineClient} from '../engine/client.js';

const C={budget:100,minQuality:80,maxLatency:5,requiredContext:1000,requiresOpenWeights:false,qualityScale:'task:v1'};
const W={inputTokens:1000000,outputTokens:0,avgResponseTokens:200};
const model=(id='m',quality=90,cost=2)=>({id,name:id,input_price_per_million:cost,output_price_per_million:8,quality_score:quality,quality_evidence:{scale:'task:v1',source:'test fixture'},ttft_ms:200,output_tokens_per_second:200,context_window:32000,open_weights:true,quality_dimensions:{coding:{score:85,evidence:{scale:'coding:v1'}},reasoning:{score:90,evidence:{scale:'reasoning:v1'}},safety:{score:97,evidence:{scale:'safety:v1'}}}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≈ ${b}`);
const scope={avgResponseTokens:200,promptP50Tokens:300,promptP95Tokens:600,peakQps:2,concurrentUsers:4};
const profile=(overrides={})=>({id:'load-2qps-4slots',source:'actual load-probe run fixture',date:'2026-12-12',measurement_kind:'end_to_end',workload_scope:{...scope},conditions:{target_qps:2,actual_qps:1.9,concurrency_cap:4,observed_max_concurrency:3,network_included:true},response_samples:Array.from({length:100},(_,i)=>({success:true,latency_seconds:(i+1)/10,input_tokens:300,output_tokens:200})),...overrides});
const empirical=(profiles=[profile()])=>({...model(),ttft_ms:null,output_tokens_per_second:null,latency_mode:'empirical_distribution',latency_profiles:profiles});

test('Simultaneous hard quality dimensions are separate from the ranking objective',()=>{
 const constraints={...C,qualityMinimums:{reasoning:{min:80,scale:'reasoning:v1'},coding:{min:90,scale:'coding:v1'},safety:{min:95,scale:'safety:v1'}}};
 const result=runCalculator([model()],constraints,W);
 assert.equal(result.rankedModels.length,0);assert.deepEqual(result.evaluatedModels[0].failedConstraints,['quality:coding']);
 assert.deepEqual(result.evaluatedModels[0].qualityChecks.map(c=>[c.dimension,c.status]),[['coding','fail'],['reasoning','pass'],['safety','pass']]);
 assert.equal(result.evaluatedModels[0].relaxations.qualityDimensions.coding,5);
 for(const ablation of objectiveAblation(result.evaluatedModels,constraints))assert.equal(ablation.order.length,0);
 const gap=constraintGapAnalysis(result,constraints)[0].gaps.find(g=>g.constraint==='qualityMinimums.coding');assert.equal(gap.required,85);
 const pass=runCalculator([model()],{...constraints,qualityMinimums:{...constraints.qualityMinimums,coding:{min:85,scale:'coding:v1'}}},W);assert.equal(pass.rankedModels.length,1);
});
test('A missing or mismatched dimension scale cannot be treated as a numeric quality pass',()=>{
 const constraints={...C,qualityMinimums:{coding:{min:50,scale:'another-coding-test'},safety:{min:95,scale:'safety:v1'}}};
 const m=model();delete m.quality_dimensions.safety;
 const row=runCalculator([m],constraints,W).evaluatedModels[0];
 assert.equal(row.qualified,false);assert.ok(row.unknownFields.includes('quality_dimensions.coding.scale'));assert.ok(row.unknownFields.includes('quality_dimensions.safety'));
 assert.equal(row.qualityChecks.find(c=>c.dimension==='coding').gap,null);
 for(const bad of [[],null,{coding:[]},{coding:{min:90,scale:''}},{coding:{min:NaN,scale:'a'}}])assert.ok(validateConstraints({...C,qualityMinimums:bad}).length);
});
test('Legacy default rows remain structurally unchanged without new optional features',()=>{
 const row=runCalculator([model()],C,W).evaluatedModels[0];
 assert.equal(Object.hasOwn(row,'qualityChecks'),false);assert.equal(Object.hasOwn(row,'latencyDistribution'),false);assert.equal(Object.hasOwn(row.relaxations,'qualityDimensions'),false);near(row.estimatedLatency,1.2);
});
test('Empirical quantiles use nearest rank and explicitly count failed attempts',()=>{
 const p=profile();p.response_samples.push({success:false,latency_seconds:60},{success:false,latency_seconds:null});
 const result=summarizeLatencyProfile(p);near(result.mean,5.05);near(result.p50,5);near(result.p95,9.5);assert.equal(result.n,100);assert.equal(result.failed,2);assert.equal(result.attempts,102);
 assert.equal(sampleQuantile([1,2,3,4],.5),2);assert.equal(Object.hasOwn(result,'ci_low'),false);assert.match(result.quantileMethod,/successful/);
 p.response_samples.push({success:false,attempted:false,latency_seconds:null,error_code:'budget_exhausted'});const incomplete=summarizeLatencyProfile(p);assert.equal(incomplete.records,103);assert.equal(incomplete.attempts,102);assert.equal(incomplete.failed,2);assert.equal(incomplete.notAttempted,1);
 const invalid=profile({response_samples:[{success:true,attempted:false,latency_seconds:1}]});assert.equal(summarizeLatencyProfile(invalid).valid,false);
});
test('Changing mean to P95 changes hard eligibility without inventing tail estimates',()=>{
 const m=empirical();assert.deepEqual(validateModel(m),[]);
 const mean=runCalculator([m],{...C,maxLatency:6},{...W,...scope,latencyStatistic:'mean'});assert.equal(mean.rankedModels.length,1);near(mean.rankedModels[0].estimatedLatency,5.05);
 const tail=runCalculator([m],{...C,maxLatency:6},{...W,...scope,latencyStatistic:'p95'});assert.equal(tail.rankedModels.length,0);assert.deepEqual(tail.evaluatedModels[0].failedConstraints,['maxLatency']);near(tail.evaluatedModels[0].relaxations.latency,3.5);
 assert.equal(calculateLatency(model(),200,{...W,latencyStatistic:'p95'}),null);
 const detail=latencyBreakdown(m,{...W,...scope,latencyStatistic:'p95'});near(detail.mean,5.05);near(detail.selectedValue,9.5);near(detail.p50,5);assert.equal(detail.n,100);
});
test('Empirical load strata require exact scope and disambiguation, never interpolation',()=>{
 const faster=profile({id:'other-load',workload_scope:{...scope,peakQps:1},conditions:{target_qps:1,concurrency_cap:4,network_included:true},response_samples:[{success:true,latency_seconds:.5}]});
 const m=empirical([profile(),faster]);
 near(empiricalLatencyStatus(m,200,{...W,...scope}).value,5.05);
 near(empiricalLatencyStatus(m,200,{...W,...scope,peakQps:1}).value,.5);
 for(const patch of [{peakQps:1.5},{concurrentUsers:5},{promptP95Tokens:601},{avgResponseTokens:201},{additionalNetworkMs:5},{additionalQueueMs:1}]){
  const w={...W,...scope,...patch};assert.equal(empiricalLatencyStatus(m,w.avgResponseTokens,w).valid,false);
 }
 const duplicates=empirical([profile(),profile({id:'same-scope-second'})]);assert.equal(empiricalLatencyStatus(duplicates,200,{...W,...scope}).valid,false);
 assert.equal(empiricalLatencyStatus(duplicates,200,{...W,...scope,latencyProfileId:'same-scope-second'}).valid,true);
});
test('Malformed empirical data fails closed instead of generating a usable latency',()=>{
 for(const p of [null,[],profile({source:''}),profile({response_samples:[]}),profile({response_samples:[{success:true,latency_seconds:NaN}]}),profile({conditions:{target_qps:8,concurrency_cap:4}}),profile({workload_scope:{avgResponseTokens:200}})]){
  assert.ok(profileErrors(p).length);assert.equal(empiricalLatencyStatus(empirical([p]),200,{...W,...scope}).value,null);assert.doesNotThrow(()=>runCalculator([empirical([p])],C,{...W,...scope}));
 }
 const failed=profile({response_samples:[{success:false,latency_seconds:3}]});assert.equal(summarizeLatencyProfile(failed).valid,false);assert.equal(empiricalLatencyStatus(empirical([failed]),200,{...W,...scope}).value,null);
});
const serviceProfile=()=>profile({id:'service',measurement_kind:'service_only',workload_scope:{...scope,peakQps:0,concurrentUsers:1},conditions:{target_qps:0,concurrency_cap:1,network_included:false,queue_excluded:true},response_samples:[{success:true,latency_seconds:2},{success:true,latency_seconds:2}]});
const queueW=(arrivalQps=.2,servers=1)=>({...W,...scope,peakQps:arrivalQps,concurrentUsers:servers,queueScenario:{enabled:true,accepted:true,profileId:'service',arrivalQps,servers,additionalNetworkMs:100}});
test('Accepted queue scenarios match closed-form M/M/1 and Erlang-C M/M/2 means',()=>{
 const m=empirical([serviceProfile()]);const one=queueLatencyScenario(m,200,queueW());
 assert.equal(one.valid,true);near(one.value,1/(.5-.2)+.1);near(one.utilization,.4);assert.equal(one.p95,null);
 const two=queueLatencyScenario(m,200,queueW(.5,2));assert.equal(two.valid,true);near(two.probabilityWait,1/3);near(two.components.queueMean,2/3);near(two.value,2+2/3+.1);
 const zero=queueLatencyScenario(m,200,queueW(0,1));near(zero.value,2.1);near(zero.components.queueMean,0);
 const row=runCalculator([m],C,queueW()).rankedModels[0];assert.equal(row.latencyMode,'queue_scenario');near(row.estimatedLatency,one.value);
});
test('Queue extrapolation rejects wall-time service substitution, unstable load and tail claims',()=>{
 assert.equal(queueLatencyScenario(empirical(),200,queueW()).valid,false);
 const m=empirical([serviceProfile()]);
 for(const w of [queueW(.5,1),{...queueW(),latencyStatistic:'p95'},{...queueW(),additionalQueueMs:1},{...queueW(),avgResponseTokens:201},{...queueW(),peakQps:.3},{...queueW(),queueScenario:{...queueW().queueScenario,accepted:false}}])assert.equal(queueLatencyScenario(m,w.avgResponseTokens,w).valid,false);
 const noQueueProof=serviceProfile();delete noQueueProof.conditions.queue_excluded;assert.equal(queueLatencyScenario(empirical([noQueueProof]),200,queueW()).valid,false);
 assert.ok(validateWorkload({...W,queueScenario:{enabled:true,accepted:true,arrivalQps:.2,servers:0}}).length);
});
test('Optional resampling intervals are deterministic and never fabricated without actual samples',()=>{
 const p=profile(),options={statistic:'p95',repetitions:100,seed:22};
 const a=bootstrapLatencyInterval(p,options);assert.deepEqual(a,bootstrapLatencyInterval(p,options));assert.equal(a.available,true);assert.ok(a.low<=a.estimate&&a.high>=a.estimate);assert.equal(a.n,100);
 const constant=bootstrapLatencyInterval(serviceProfile(),{statistic:'mean',repetitions:100});assert.equal(constant.low,2);assert.equal(constant.high,2);
 assert.equal(bootstrapLatencyInterval(profile({response_samples:[{success:true,latency_seconds:2}]})).available,false);
 assert.equal(bootstrapLatencyInterval(null).available,false);
});

const classes=[{id:'routine',share:.7,minQuality:60,qualityScale:'task:v1'},{id:'complex',share:.3,minQuality:90,qualityScale:'task:v1'}];
const pool=[model('cheap',70,2),model('balanced',90,5),model('strong',95,7)];
function bruteForce(models,c,w,options){
 let cheapest=Infinity;
 const fixed=(w.monthlyEvalCost||0)+(w.monthlyInfraCost||0)+(w.monthlyComplianceCost||0)+(w.monthlyOpsCost||0)+(w.fineTuneCost||0)/(w.amortizationMonths||12),steps=Math.round(1/(options.gridStep||.1)),f=options.fallbackRate||0;
 for(let a=0;a<models.length;a++)for(let b=0;b<models.length;b++)if(a!==b)for(let x=0;x<=steps;x++)for(let y=0;y<=steps;y++){
  const shares=[x/steps,y/steps];let valid=true,totalA=0;
  for(let k=0;k<2;k++){
   const ca=options.classes[k],r=shares[k],ma=models[a],mb=models[b];totalA+=ca.share*r;
   if(r>0&&(ma.quality_score<ca.minQuality||ma.quality_evidence.scale!==ca.qualityScale))valid=false;
   if((r<1||r>0&&f>0)&&(mb.quality_score<ca.minQuality||mb.quality_evidence.scale!==ca.qualityScale))valid=false;
   const la=ma.ttft_ms/1000+w.avgResponseTokens/ma.output_tokens_per_second,lb=mb.ttft_ms/1000+w.avgResponseTokens/mb.output_tokens_per_second;
   if(r>0&&la>c.maxLatency||r<1&&lb>c.maxLatency||r>0&&f>0&&la+lb>c.maxLatency)valid=false;
  }
  if(totalA===0||totalA===1&&f===0||!valid)continue;
  const costA=(w.inputTokens*models[a].input_price_per_million+w.outputTokens*models[a].output_price_per_million)/1e6,costB=(w.inputTokens*models[b].input_price_per_million+w.outputTokens*models[b].output_price_per_million)/1e6;
  const cost=totalA*costA+(1-totalA+totalA*f)*costB+fixed;
  if(cost<=c.budget&&cost<cheapest)cheapest=cost;
 }
 return cheapest;
}
test('Portfolio optimizer matches independent exhaustive allocation arithmetic and counts fixed TCO once',()=>{
 const w={...W,monthlyInfraCost:3,monthlyEvalCost:2,fineTuneCost:120,amortizationMonths:12};
 for(const fallbackRate of [0,.1,.5])for(const gridStep of [.1,.25,.5]){
  const options={classes,fallbackRate,gridStep},result=optimizePortfolio(pool,C,w,options);assert.equal(result.success,true);assert.equal(result.feasible,true);near(result.recommendation.monthlyCost,bruteForce(pool,C,w,options));near(result.recommendation.components.fixed,15);assert.equal(result.recommendation.quality,null);
 }
 const plain=optimizePortfolio(pool,C,W,{classes});near(plain.recommendation.monthlyCost,2.9);near(plain.singleModelBaseline.monthlyCost,5);near(plain.comparison.savingsAgainstSingle,2.1);
 assert.ok(plain.recommendation.allocations.find(c=>c.classId==='complex').secondaryQuality>=90);assert.deepEqual(optimizePortfolio(pool,C,W,{classes}),plain);
});
test('Portfolio preserves budget, serial fallback, global multidimensional and evidence requirements',()=>{
 const failBudget=optimizePortfolio(pool,{...C,budget:3.1},W,{classes,fallbackRate:.1});assert.equal(failBudget.feasible,false);near(failBudget.gaps.find(g=>g.kind==='budget').required,3.25);
 const failFallback=optimizePortfolio(pool,{...C,maxLatency:2},W,{classes,fallbackRate:.1});assert.equal(failFallback.feasible,false);assert.ok(failFallback.gaps.some(g=>g.kind==='serial_fallback_latency'));
 const safety=optimizePortfolio(pool,{...C,qualityMinimums:{safety:{min:99,scale:'safety:v1'}}},W,{classes});assert.equal(safety.feasible,false);assert.ok(safety.gaps[0].ineligible.every(r=>r.failedConstraints.includes('quality:safety')));
 const absent=optimizePortfolio(pool,C,W,{classes:classes.map(c=>({...c,qualityScale:'wrong-scale'}))});assert.equal(absent.feasible,false);assert.ok(absent.gaps[0].ineligible.every(r=>r.missingEvidence.includes('quality_scale')));
 assert.equal(optimizePortfolio(pool,C,{...W,latencyStatistic:'p95'},{classes,fallbackRate:.1}).success,false);
});
test('Portfolio search boundaries are explicit and no singleton or missing model is silently accepted',()=>{
 const large=Array.from({length:41},(_,i)=>model(String(i)));assert.equal(optimizePortfolio(large,C,W,{classes}).success,false);
 assert.equal(optimizePortfolio(large,C,W,{classes,candidateIds:['0','1']}).success,true);
 assert.equal(optimizePortfolio(pool,C,W,{classes,candidateIds:['missing','cheap']}).success,false);
 assert.equal(optimizePortfolio(pool,C,W,{classes,gridStep:.3}).success,false);
 assert.equal(optimizePortfolio([pool[0]],C,W,{classes}).success,false);
 assert.equal(optimizePortfolio({},C,W,{classes}).success,false);
});
test('Worker runner computes complete engine/diagnostics with explicit compact diagnostic output',()=>{
 const models=Array.from({length:25},(_,i)=>model(String(i),90,i+1)),runner=createEngineRunner(),payload={models,constraints:C,workload:W,diagnostics:true,portfolio:{classes,candidateIds:['0','1']}};
 const result=runner(payload);assert.equal(result.analysis.evaluatedModels.length,25);assert.equal(result.diagnostics.sensitivity.quality.length,6);assert.equal(result.diagnostics.sensitivity.quality[0].totalRanked,25);assert.equal(result.diagnostics.sensitivity.quality[0].scores.length,20);assert.equal(result.diagnostics.sensitivity.quality[0].truncated,true);assert.equal(result.portfolio.success,true);
 const full=runner({...payload,fullDiagnostics:true});assert.equal(full.diagnostics.sensitivity.quality[0].scores.length,25);assert.equal(full.analysis.cache,'unchanged');
});
test('Latest-job-wins client terminates superseded work and rejects late stale output',async()=>{
 const workers=[];
 const factory=()=>{const w={onmessage:null,onerror:null,terminated:false,postMessage(message){this.message=message;},terminate(){this.terminated=true;}};workers.push(w);return w;};
 const client=new EngineClient({workerFactory:factory,debounceMs:0});
 const first=client.analyze({value:1});const aborted=assert.rejects(first,{name:'AbortError'});
 await new Promise(resolve=>setTimeout(resolve,5));const old=workers[0],lateHandler=old.onmessage;
 const payload={value:2},second=client.analyze(payload);payload.value=99;
 await aborted;await new Promise(resolve=>setTimeout(resolve,5));assert.equal(old.terminated,true);assert.equal(workers[1].message.payload.value,2);
 lateHandler({data:{jobId:old.message.jobId,ok:true,result:{value:'stale',timing:{}}}});
 workers[1].onmessage({data:{jobId:workers[1].message.jobId,ok:true,result:{value:'latest',timing:{computeMs:1}}}});
 const result=await second;assert.equal(result.value,'latest');assert.equal(result.jobId,2);assert.equal(result.timing.execution,'worker');client.dispose();assert.equal(workers[1].terminated,true);
 await assert.rejects(client.analyze({}),/disposed/);
});
test('Main-thread fallback is explicit in timing and worker failures are not disguised as results',async()=>{
 const client=new EngineClient({debounceMs:0});const r=await client.analyze({models:[model()],constraints:C,workload:W});assert.equal(r.analysis.success,true);assert.equal(r.timing.execution,'main-thread-fallback');client.dispose();
 const bad=new EngineClient({workerFactory:()=>{throw new Error('blocked');},debounceMs:0});await assert.rejects(bad.analyze({}),/blocked/);bad.dispose();
});
test('Unknown points or incompatible quality scales cannot acquire intervals through null-to-zero coercion',()=>{
 const r={model:{quality_score:null,cost_evidence:{ci_low:0,ci_high:10},latency_evidence:{response_ci_low:0,response_ci_high:10}},effectiveQuality:null,monthlyCost:null,estimatedLatency:null,qualityEvidence:{ci_low:0,ci_high:10},unknownFields:[]};
 assert.deepEqual(metricIntervals(r),{quality:null,latency:null,cost:null,complete:false,note:'Intervals are only those explicitly supplied for this scenario. No band is inferred from point estimates.'});
 const mismatch={...r,effectiveQuality:5,qualityEvidence:{ci_low:0,ci_high:10},unknownFields:['quality_scale']};assert.equal(metricIntervals(mismatch).quality,null);
});

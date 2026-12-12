import test from 'node:test';
import assert from 'node:assert/strict';
import {runCalculator,getParetoFrontier,dominates,calculateLatency,costBreakdown,rowQuality,validateModel} from '../engine/index.js';
import {scoreBreakdown,weightSensitivity,objectiveAblation,dominanceExplanation,intervalDominates,kneePoint,latencyBreakdown,portfolioAnalysis,createCalculator,metricIntervals,constraintGapAnalysis,uncertaintyReport} from '../engine/insights.js';
import {SAMPLE_MODELS,DEFAULT_CONSTRAINTS as C,DEFAULT_WORKLOAD as W} from '../data/models.js';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≈ ${b}`);
function random(seed=1){return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/2**32;};}
function fixture(i,cost,quality,latency){return {model:{id:String(i),quality_score:quality},monthlyCost:cost,estimatedLatency:latency};}

test('Fenwick Pareto algorithm agrees with exhaustive strict dominance, including duplicates',()=>{
 const rnd=random(42);
 for(let trial=0;trial<30;trial++){
  const rows=Array.from({length:120},(_,i)=>fixture(i,Math.floor(rnd()*10),Math.floor(rnd()*101),Math.floor(rnd()*8)));
  rows.push({...rows[0],model:{...rows[0].model,id:'duplicate'}});
  const expected=rows.filter(a=>!rows.some(b=>dominates(b,a))).map(r=>r.model.id);
  assert.deepEqual(getParetoFrontier(rows).map(r=>r.model.id),expected);
 }
});
test('Tied Pareto triples remain; incomplete and invalid objectives cannot qualify for frontier',()=>{
 const a=fixture(1,1,90,1),b=fixture(2,1,90,1),c=fixture(3,1,80,1);
 assert.deepEqual(getParetoFrontier([c,b,a]).map(r=>r.model.id),['2','1']);
 assert.deepEqual(getParetoFrontier([fixture(1,null,90,1),fixture(2,1,90,NaN),fixture(3,-1,90,1),fixture(4,1,null,1)]),[]);
});
test('Weighted formula uses absolute quality and constraint headroom, not candidate pool',()=>{
 const a=runCalculator(SAMPLE_MODELS,C,W).rankedModels.find(r=>r.model.name==='Atlas');
 const alone=runCalculator([SAMPLE_MODELS[0]],C,W).rankedModels[0];
 close(a.weightedScore,alone.weightedScore);
 const s=scoreBreakdown(a,C);close(s.score,58.7);close(s.components.reduce((sum,c)=>sum+c.contribution,0),s.score);
 assert.deepEqual(s.components.map(c=>c.normalized),[.92,.55,1-4.1/5]);
 const rejected=runCalculator(SAMPLE_MODELS,{...C,budget:40},W).evaluatedModels[0];
 assert.equal(scoreBreakdown(rejected,{...C,budget:40}).score,null);
});
test('Weight sensitivity and objective ablation never reinstate hard-filtered models',()=>{
 const r=runCalculator(SAMPLE_MODELS,{...C,budget:40},W);
 for(const scenario of [...weightSensitivity(r.evaluatedModels,{...C,budget:40}),...objectiveAblation(r.evaluatedModels,{...C,budget:40})]){assert.deepEqual(scenario.order,['demo/nova']);close(Object.values(scenario.weights).reduce((a,b)=>a+b,0),1);}
});
test('Quality dimensions use their own comparable scale and missing values never fall back',()=>{
 const m={...SAMPLE_MODELS[0],demo:false,quality_dimensions:{coding:{score:50,evidence:{scale:'coding-set-v1'}}}};
 const c={...C,minQuality:40,qualityDimension:'coding',qualityScale:'coding-set-v1'};
 const r=runCalculator([m],c,W);assert.equal(r.rankedModels[0].effectiveQuality,50);assert.equal(r.rankedModels[0].model.quality_score,92);
 assert.equal(runCalculator([m],{...c,qualityDimension:'safety'},W).rankedModels.length,0);
 assert.equal(runCalculator([m],{...c,qualityScale:'another-test'},W).rankedModels.length,0);
});
test('Costs include explicit discount, scaling, and fixed TCO only once',()=>{
 const m=SAMPLE_MODELS[0],w={...W,volumeMultiplier:2,negotiatedDiscountPct:10,monthlyInfraCost:20,monthlyEvalCost:5,fineTuneCost:120,amortizationMonths:12};
 const r=costBreakdown(m,w);close(r.total,116);close(r.usageSubtotal,90);close(r.usageDiscount,9);
 assert.equal(runCalculator([m],C,{...w,volumeMultiplier:0}).success,false);
});
test('Latency adds only explicit additional overhead and rejects wall-time throughput',()=>{
 const r=latencyBreakdown(SAMPLE_MODELS[0],{...W,additionalNetworkMs:100,additionalQueueMs:500,p95ResponseTokens:400,peakQps:4});
 close(r.mean,4.7);close(r.highOutputScenario,8.7);close(r.estimatedInFlight,18.8);
 assert.equal(calculateLatency({...SAMPLE_MODELS[0],latency_evidence:{throughput_kind:'wall_time'}},200),null);
});
test('Dominance explanation identifies objectives and intervals remain absent unless supplied',()=>{
 const rows=runCalculator(SAMPLE_MODELS,C,W).evaluatedModels;
 const r=dominanceExplanation(rows[0],rows[2]);assert.equal(r.dominates,true);assert.deepEqual(r.wins,['quality','cost','latency']);
 assert.equal(metricIntervals(rows[0]).quality,null);assert.equal(intervalDominates(rows[0],rows[2]),null);
 const a={...rows[0],qualityEvidence:{ci_low:91,ci_high:93},model:{...rows[0].model,cost_evidence:{ci_low:44,ci_high:46},latency_evidence:{response_ci_low:4,response_ci_high:4.2}}};
 const b={...rows[2],qualityEvidence:{ci_low:89,ci_high:90},model:{...rows[2].model,cost_evidence:{ci_low:61,ci_high:63},latency_evidence:{response_ci_low:4.9,response_ci_high:5.1}}};
 assert.equal(intervalDominates(a,b),true);
});
test('Knee heuristic returns a Pareto option and is labeled pool-dependent',()=>{const r=runCalculator(SAMPLE_MODELS,C,W);const k=kneePoint(r.paretoFrontier);assert.ok(r.paretoFrontier.some(r=>r.model.id===k.id));assert.match(k.warning,/candidate pool/);assert.equal(kneePoint([]),null);});
test('Structured constraint gaps distinguish evidence from relaxable limits',()=>{
 const r=runCalculator([...SAMPLE_MODELS,{...SAMPLE_MODELS[0],id:'unknown',quality_score:null}],{...C,budget:20},W),g=constraintGapAnalysis(r,{...C,budget:20});
 assert.equal(g.at(-1).canQualifyByRelaxing,false);assert.ok(g[0].gaps.some(x=>x.constraint==='budget'));
});
test('Portfolio simulates serial fallback, counts fixed costs once, does not invent routed quality',()=>{
 const r=runCalculator(SAMPLE_MODELS,{...C,budget:200},W);
 const p=portfolioAnalysis(r.evaluatedModels,{...W,monthlyInfraCost:10},{primaryId:'demo/nova',secondaryId:'demo/atlas',primaryShare:.7,fallbackRate:.1});
 close(p.monthlyCost,28*.7+45*.3+45*.7*.1+10);assert.equal(p.quality,null);close(p.worstFallbackPathLatency,8.9);
 assert.equal(portfolioAnalysis(r.evaluatedModels,W,{primaryId:'demo/nova',secondaryId:'demo/nova'}).success,false);
});
test('Incremental engine reuses only exact input signatures, invalidates in-place mutations',()=>{
 const calc=createCalculator(),models=structuredClone(SAMPLE_MODELS);
 const a=calc(models,C,W);assert.equal(a.cache,'full');
 assert.equal(calc(models,C,W).cache,'unchanged');
 const b=calc(models,C,W,{quality:.6,cost:.2,latency:.2});assert.equal(b.cache,'weights');
 const expected=runCalculator(models,C,W,{quality:.6,cost:.2,latency:.2});assert.deepEqual(b.rankedModels.map(r=>[r.model.id,r.weightedScore]),expected.rankedModels.map(r=>[r.model.id,r.weightedScore]));
 models[0].input_price_per_million=100;assert.equal(calc(models,C,W).cache,'full');
});

test('Conservative interval sweep matches exhaustive comparisons, including zero-width intervals',()=>{
 const random=rngForIntervals();
 for(let trial=0;trial<12;trial++){
  const rows=Array.from({length:60},(_,i)=>{const c=Math.floor(random()*50)+5,l=Math.floor(random()*9)+1,q=Math.floor(random()*80)+10,spread=trial%2;return {...fixture(i,c,q,l),qualityEvidence:{ci_low:q-spread,ci_high:q+spread},model:{id:String(i),quality_score:q,cost_evidence:{ci_low:c-spread,ci_high:c+spread},latency_evidence:{response_ci_low:l-spread,response_ci_high:l+spread}}};});
  const report=uncertaintyReport(rows);
  for(const state of report.rows){const target=rows.find(r=>r.model.id===state.id);const actual=rows.some(other=>other!==target&&intervalDominates(other,target));assert.equal(!!state.dominatedBy,actual);}
 }
 function rngForIntervals(){let seed=42;return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
});

test('Untrusted malformed evidence and dimension arrays are rejected without crashing calculations',()=>{
 for(const patch of [{quality_evidence:[]},{quality_evidence:{scale:{bad:true}}},{quality_dimensions:[]},{quality_dimensions:{coding:[]}},{quality_dimensions:{coding:{score:80,evidence:[]}}},{latency_evidence:'not an object'},{raw_pricing:{overrides:{bad:true}}}]){
  const model={...SAMPLE_MODELS[0],...patch};assert.ok(validateModel(model,{allowUnknown:true}).length>0);assert.doesNotThrow(()=>runCalculator([model],C,W));
 }
});
test('Conditional provider pricing remains unknown until a reviewed fixed-rate profile is applied',()=>{
 const model={...SAMPLE_MODELS[0],raw_pricing:{prompt:'0.0000035',completion:'0.00001',overrides:[{min_prompt_tokens:200000,prompt:'0.000007'}]}};
 const r=runCalculator([model],C,W);assert.equal(r.evaluatedModels[0].monthlyCost,null);assert.match(r.evaluatedModels[0].explanations.join(' '),/conditional pricing/);
 const override=runCalculator([{...model,pricing_override:true}],C,W);assert.equal(override.evaluatedModels[0].monthlyCost,45);
});

test('Explicit expired lifecycle is a deterministic non-relaxable hard failure, future warnings are not expiry',()=>{
 const expired={...SAMPLE_MODELS[0],lifecycle_status:'expired',expiration_date:'2099-01-01'};
 const r=runCalculator([expired],C,W);assert.equal(r.rankedModels.length,0);assert.deepEqual(r.evaluatedModels[0].nonRelaxableConstraints,['Availability']);assert.equal(constraintGapAnalysis(r,C)[0].canQualifyByRelaxing,false);
 const warning=runCalculator([{...expired,lifecycle_status:'expiration_announced',expiration_date:'2000-01-01'}],C,W);assert.equal(warning.rankedModels.length,1);
 // Only the snapshot status governs replay, never the importing computer's clock.
 assert.equal(warning.evaluatedModels[0].failedConstraints.length,0);
});

const observedFixture=()=>({...SAMPLE_MODELS[0],ttft_ms:null,output_tokens_per_second:null,latency_mode:'observed_workload',latency_evidence:{kind:'observed_workload',mean_response_seconds:2.75,n:30,source:'run/local-measurement',date:'2026-12-12',workload_scope:{avgResponseTokens:200,promptP50Tokens:null,promptP95Tokens:null,peakQps:0,concurrentUsers:0}}});
test('Scoped observed latency qualifies without invented TTFT/decode and enforces hard response limit',()=>{
 const model=observedFixture();assert.deepEqual(validateModel(model),[]);
 const r=runCalculator([model],C,W);assert.equal(r.rankedModels.length,1);assert.equal(r.rankedModels[0].estimatedLatency,2.75);assert.equal(r.rankedModels[0].latencyMode,'observed_workload');assert.deepEqual(r.rankedModels[0].unknownFields,[]);
 const strict=runCalculator([model],{...C,maxLatency:2},W);assert.deepEqual(strict.evaluatedModels[0].failedConstraints,['maxLatency']);assert.equal(strict.rankedModels.length,0);close(strict.evaluatedModels[0].relaxations.latency,.75);
 const d=latencyBreakdown(model,W);assert.equal(d.mode,'observed_workload');assert.equal(d.mean,2.75);assert.equal(d.highOutputScenario,null);assert.match(d.formula,/no token-based extrapolation/);
});
test('Any observed workload-scope change or added network/queue overhead invalidates reuse',()=>{
 for(const patch of [{avgResponseTokens:201},{promptP50Tokens:100},{promptP95Tokens:400},{peakQps:1},{concurrentUsers:1},{additionalNetworkMs:10},{additionalQueueMs:10}]){
  const r=runCalculator([observedFixture()],C,{...W,...patch});assert.equal(r.rankedModels.length,0);assert.equal(r.evaluatedModels[0].estimatedLatency,null);assert.deepEqual(r.evaluatedModels[0].unknownFields,['estimatedLatency']);assert.match(r.evaluatedModels[0].explanations.join(' '),/scope|different workload|overhead/);assert.ok(!r.evaluatedModels[0].explanations.includes('Meets your estimated response-time limit.'));
 }
 // Monthly totals affect cost, not the accepted per-request latency scope.
 assert.equal(runCalculator([observedFixture()],{...C,budget:1000},{...W,inputTokens:20000000,outputTokens:2000000}).rankedModels[0].estimatedLatency,2.75);
});
test('Ambiguous or malformed observed measurements remain unknown and fail evidence validation',()=>{
 for(const patch of [{n:0},{n:1.5},{mean_response_seconds:0},{mean_response_seconds:NaN},{source:''},{date:'not a date'},{kind:'guess'},{workload_scope:{avgResponseTokens:200}},{workload_scope:[]}]){
  const model=observedFixture();Object.assign(model.latency_evidence,patch);assert.ok(validateModel(model,{allowUnknown:true}).length);assert.equal(calculateLatency(model,200,W),null);assert.equal(runCalculator([model],C,W).rankedModels.length,0);
 }
});

test('Explicit non-USD prices cannot silently participate in a USD budget comparison',()=>{
 for(const values of [{currency:'EUR',pricing_currency:undefined},{pricing_currency:'INR'},{currency:'USD',pricing_currency:'JPY'}]){
  const model={...SAMPLE_MODELS[0],...values};const r=runCalculator([model],C,W);assert.equal(r.rankedModels.length,0);assert.equal(r.evaluatedModels[0].monthlyCost,null);assert.deepEqual(r.evaluatedModels[0].costBreakdown.components,{});assert.match(r.evaluatedModels[0].explanations.join(' '),/currency \/ FX unknown/);
 }
 const converted={...SAMPLE_MODELS[0],currency:'INR',pricing_currency:'USD',pricing_override:true,input_price_per_million:3.5*.012,output_price_per_million:10*.012,pricing_evidence:{currency:'INR',usd_per_currency:.012,fx_source:'User supplied quote',fx_date:'2026-12-12'}};
 close(runCalculator([converted],C,W).rankedModels[0].monthlyCost,.54);
});

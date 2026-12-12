/** Reproducible local microbenchmark. Does not measure DOM, network, inference, or universal hardware latency. */
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import fs from 'node:fs';
import {runCalculator,getParetoFrontier} from '../engine/index.js';
import {createCalculator} from '../engine/insights.js';
import {createEngineRunner} from '../engine/job.js';
import crypto from 'node:crypto';
const constraints={budget:1000,minQuality:0,maxLatency:100,requiredContext:100,requiresOpenWeights:false,qualityScale:'synthetic-performance-fixture'};
const workload={inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200};
function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function fixture(n,worst){const random=rng(100+n);return Array.from({length:n},(_,i)=>({id:`fixture/${i}`,name:`Synthetic ${i}`,provider:'Synthetic performance fixture',demo:false,quality_evidence:{scale:'synthetic-performance-fixture',kind:'fictional',method:'Synthetic values, not a benchmark measurement of an AI model'},input_price_per_million:worst?1+i/n*9:random()*10,output_price_per_million:worst?2:random()*20,quality_score:worst?80+i/n*20:60+random()*40,ttft_ms:worst?100:random()*1500,output_tokens_per_second:worst?50:10+random()*100,context_window:128000,open_weights:true}));}
function measure(fn,repeats=15){const times=[];let last;for(let i=0;i<repeats;i++){const start=performance.now();last=fn();times.push(performance.now()-start);}const sorted=[...times].sort((a,b)=>a-b);return {median_ms:sorted[Math.floor(sorted.length/2)],p95_ms:sorted[Math.ceil(sorted.length*.95)-1],min_ms:sorted[0],max_ms:sorted.at(-1),last};}
const records=[];
const clean=({last,...timings})=>Object.fromEntries(Object.entries(timings).map(([k,v])=>[k,Number(v.toFixed(3))]));
for(const n of [466,1000,5000])for(const worst of [false,true]){
 const models=fixture(n,worst);runCalculator(models,constraints,workload);
 const full=measure(()=>runCalculator(models,constraints,workload));
 const pareto=measure(()=>getParetoFrontier(full.last.qualifiedModels));
 const calc=createCalculator();calc(models,constraints,workload);let toggle=false;
 const weights=measure(()=>{toggle=!toggle;return calc(models,constraints,workload,toggle?{quality:.6,cost:.2,latency:.2}:{quality:.4,cost:.3,latency:.3});});
 records.push({size:n,shape:worst?'all Pareto':'mixed',qualified:full.last.qualifiedModels.length,frontier:full.last.paretoFrontier.length,full_engine:clean(full),pareto_only:clean(pareto),weight_edit_including_signature:clean(weights)});
}
const heavyRecords=[];
for(const n of [466,1000,5000])for(const filterHeavy of [false,true]){
 const models=fixture(n,!filterHeavy).map((m,i)=>({...m,quality_dimensions:{reasoning:{score:filterHeavy?50+i%51:95,evidence:{scale:'perf-reasoning'}},coding:{score:filterHeavy?60+i%41:95,evidence:{scale:'perf-coding'}},safety:{score:filterHeavy?70+i%31:99,evidence:{scale:'perf-safety'}}},quality_evidence:{...m.quality_evidence,ci_low:Math.max(0,m.quality_score-1),ci_high:Math.min(100,m.quality_score+1)},cost_evidence:{ci_low:10*m.input_price_per_million+m.output_price_per_million-.1,ci_high:10*m.input_price_per_million+m.output_price_per_million+.1},latency_evidence:{response_ci_low:Math.max(0,m.ttft_ms/1000+200/m.output_tokens_per_second-.1),response_ci_high:m.ttft_ms/1000+200/m.output_tokens_per_second+.1}}));
 const c={...constraints,qualityMinimums:{reasoning:{min:75,scale:'perf-reasoning'},coding:{min:75,scale:'perf-coding'},safety:{min:90,scale:'perf-safety'}}};
 const payload={models,constraints:c,workload,diagnostics:true,portfolio:{candidateIds:models.slice(0,40).map(m=>m.id),classes:[{id:'routine',share:.7,minQuality:65,qualityScale:constraints.qualityScale},{id:'complex',share:.3,minQuality:80,qualityScale:constraints.qualityScale}],gridStep:.1,fallbackRate:.1}};
 // New runner per repetition guarantees a full evaluation, never an unchanged cache hit.
 createEngineRunner()(payload);
 const full=measure(()=>createEngineRunner()(payload));
 heavyRecords.push({size:n,shape:filterHeavy?'heavy dimensional filtering':'all Pareto plus supplied intervals',qualified:full.last.analysis.qualifiedModels.length,frontier:full.last.analysis.paretoFrontier.length,portfolioCandidates:40,portfolioAllocations:full.last.portfolio.search?.evaluatedAllocations||0,full_engine_diagnostics_optimizer:clean(full)});
}
const assuranceRecords=[];
for(const n of [466,1000,5000])for(const complete of [false,true]){
 const w={...workload,avgResponseTokens:100,promptP50Tokens:50,promptP95Tokens:100,peakQps:1,concurrentUsers:2,latencyStatistic:'p95'};
 const c={...constraints,evidencePolicy:{mode:'strict',asOf:'2026-12-12T12:00:00Z'}};
 // The shared sample array reduces fixture memory only. Timing still executes every
 // candidate's validation, matching, quantiles and evidence policy separately.
 const samples=Array.from({length:100},(_,i)=>({success:true,latency_seconds:1+(i%5)/10}));
 const models=fixture(n,false).map(m=>complete?{...m,quality_evidence:{kind:'performance_fixture',model_id:m.id,scale:constraints.qualityScale,source:'Synthetic performance-only source',method:'Synthetic metadata exercising completeness checks, not actual AI evidence',date:'2026-12-11',n:100,ci_low:Math.max(0,m.quality_score-5),ci_high:Math.min(100,m.quality_score+5),confidence_level:.95,ci_method:'Synthetic performance-only interval'},pricing_source_url:'https://example.test/synthetic-pricing',observed_at:'2026-12-12T10:00:00Z',latency_mode:'empirical_distribution',latency_profiles:[{id:'synthetic-profile',model_id:m.id,source:'Synthetic timing fixture',method:'Synthetic values for computation measurement only',date:'2026-12-11',measurement_kind:'end_to_end',workload_scope:{avgResponseTokens:100,promptP50Tokens:50,promptP95Tokens:100,peakQps:1,concurrentUsers:2},conditions:{target_qps:1,actual_qps:.8,concurrency_cap:2,observed_max_concurrency:2,network_included:true},response_samples:samples}]}:m);
 runCalculator(models,c,w);
 const measured=measure(()=>runCalculator(models,c,w));
 assuranceRecords.push({size:n,shape:complete?'complete synthetic assurance metadata plus 100 stored response samples per candidate':'incomplete catalog-like metadata',qualified:measured.last.qualifiedModels.length,ready:measured.last.evaluatedModels.filter(r=>r.evidenceReadiness.ready).length,full_engine_with_evidence_policy:clean(measured)});
 if(complete&&n===5000){
  const payload={models,constraints:c,workload:w,diagnostics:true,portfolio:{candidateIds:models.slice(0,40).map(m=>m.id),classes:[{id:'routine',share:.7,minQuality:65,qualityScale:constraints.qualityScale},{id:'complex',share:.3,minQuality:80,qualityScale:constraints.qualityScale}],gridStep:.1,fallbackRate:0}};
  createEngineRunner()(payload);
  const full=measure(()=>createEngineRunner()(payload));
  assuranceRecords.push({size:n,shape:'complete assurance plus full diagnostics and 40-model optimizer',qualified:full.last.analysis.qualifiedModels.length,ready:full.last.analysis.evaluatedModels.filter(r=>r.evidenceReadiness.ready).length,portfolioAllocations:full.last.portfolio.search?.evaluatedAllocations||0,full_engine_with_evidence_policy:clean(full)});
 }

}
const sourceFiles=['engine/evidence.js','engine/index.js','engine/insights.js','engine/latency.js','engine/portfolio.js','engine/job.js','engine/client.js','engine/worker.js','tests/benchmark-engine.mjs'];
const report={version:'14.0',measuredOn:'2026-12-12',method:'15 repetitions after one warmup. Full engine includes validation, monetary estimates, explanation strings, eligibility, ranking and Pareto. Weight-only includes exact JSON input signature. Heavy pipeline adds three simultaneous dimension minima, 18 weight scenarios, 3 ablations, interval sweep, knee heuristic, gaps, and exhaustive two-model/10%-grid/10%-fallback search over an explicit 40-model shortlist. New runner each heavy repetition prevents unchanged-cache reuse. Assurance fixtures additionally check strict evidence policy for incomplete catalog-like metadata and complete synthetic metadata with 100 response samples per candidate. No browser DOM, worker-message copies, I/O, API, bootstrap resampling, or inference included.',runtime:process.version,platform:process.platform,architecture:process.arch,cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,sourceSHA256:Object.fromEntries(sourceFiles.map(path=>[path,crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')])),records,heavyRecords,assuranceRecords,guarantee:'Measurements on this runtime only; no universal sub-100 ms guarantee. Heavy computations should run in the provided worker, not synchronously on the UI thread.'};
console.log(JSON.stringify(report,null,2));
const output=process.argv[2];if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');

/** Reproducible local microbenchmark. Does not measure DOM, network, inference, or universal hardware latency. */
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import fs from 'node:fs';
import {runCalculator,getParetoFrontier} from '../engine/index.js';
import {createCalculator} from '../engine/insights.js';
const constraints={budget:1000,minQuality:0,maxLatency:100,requiredContext:100,requiresOpenWeights:false,qualityScale:'synthetic-performance-fixture'};
const workload={inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200};
function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function fixture(n,worst){const random=rng(100+n);return Array.from({length:n},(_,i)=>({id:`fixture/${i}`,name:`Synthetic ${i}`,provider:'Synthetic performance fixture',demo:false,quality_evidence:{scale:'synthetic-performance-fixture',kind:'fictional',method:'Synthetic values, not a benchmark measurement of an AI model'},input_price_per_million:worst?1+i/n*9:random()*10,output_price_per_million:worst?2:random()*20,quality_score:worst?80+i/n*20:60+random()*40,ttft_ms:worst?100:random()*1500,output_tokens_per_second:worst?50:10+random()*100,context_window:128000,open_weights:true}));}
function measure(fn,repeats=15){const times=[];let last;for(let i=0;i<repeats;i++){const start=performance.now();last=fn();times.push(performance.now()-start);}const sorted=[...times].sort((a,b)=>a-b);return {median_ms:sorted[Math.floor(sorted.length/2)],p95_ms:sorted[Math.ceil(sorted.length*.95)-1],min_ms:sorted[0],max_ms:sorted.at(-1),last};}
const records=[];
for(const n of [466,1000,5000])for(const worst of [false,true]){
 const models=fixture(n,worst);runCalculator(models,constraints,workload);
 const full=measure(()=>runCalculator(models,constraints,workload));
 const pareto=measure(()=>getParetoFrontier(full.last.qualifiedModels));
 const calc=createCalculator();calc(models,constraints,workload);let toggle=false;
 const weights=measure(()=>{toggle=!toggle;return calc(models,constraints,workload,toggle?{quality:.6,cost:.2,latency:.2}:{quality:.4,cost:.3,latency:.3});});
 const clean=({last,...timings})=>Object.fromEntries(Object.entries(timings).map(([k,v])=>[k,Number(v.toFixed(3))]));
 records.push({size:n,shape:worst?'all Pareto':'mixed',qualified:full.last.qualifiedModels.length,frontier:full.last.paretoFrontier.length,full_engine:clean(full),pareto_only:clean(pareto),weight_edit_including_signature:clean(weights)});
}
const report={method:'15 repetitions after one warmup; exact synthetic workload held fixed. Full engine includes validation, monetary estimates, explanation strings, eligibility, ranking and Pareto. Weight-only includes exact JSON input signature. No browser DOM, I/O, API, or inference included.',runtime:process.version,platform:process.platform,architecture:process.arch,cpu:os.cpus()[0]?.model,records,guarantee:'Measurements on this runtime only; no universal sub-100 ms guarantee.'};
console.log(JSON.stringify(report,null,2));
const output=process.argv[2];if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');

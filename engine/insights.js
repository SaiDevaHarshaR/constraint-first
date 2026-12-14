import {utilities,formulaFor} from './decision-science.js';
/* Auditable decision diagnostics. No provider calls and no invented measurements. */
import { DEFAULT_WEIGHTS, observedLatencyStatus, calculateWeightedScore, calculateLatency, rowQuality, dominates, getParetoFrontier, runCalculator, costBreakdown, validateWeights, REALISM_DEFAULTS } from './index.js';
import { empiricalLatencyStatus } from './latency.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const keys=['quality','cost','latency'];
const rank=(rows,constraints,weights)=>rows.filter(r=>r.qualified).map(r=>({...r,weightedScore:calculateWeightedScore(r,constraints,weights)})).sort((a,b)=>b.weightedScore-a.weightedScore);
export const SCORE_FORMULA='100 × [w_quality × (quality / 100) + w_cost × (1 − monthly_cost / budget) + w_latency × (1 − response_seconds / response_limit)]';
export const METHODOLOGY_VERSION='constraint-first/14.0';

export function scoreBreakdown(row,constraints,weights=DEFAULT_WEIGHTS){
  const eligible=row?.qualified===true;
  const values={quality:row?rowQuality(row):null,cost:row?.monthlyCost??null,latency:row?.estimatedLatency??null};
  const method=constraints.decisionMethod;
  const normalized=row?utilities(row,constraints):{quality:null,cost:null,latency:null};
  const components=keys.map(key=>({key,raw:values[key],normalized:normalized[key],weight:weights[key],contribution:eligible&&finite(normalized[key])&&(!method||['linear','fixed_utility'].includes(method.method))?100*normalized[key]*weights[key]:null}));
  return {eligible,score:eligible?calculateWeightedScore(row,constraints,weights)*100:null,components,formula:method?formulaFor(method):SCORE_FORMULA,normalization:method&&method.method!=='linear'?'Fixed reference utilities, independent of candidate pool and hard limits. Product/distance scores do not have additive contributions.':'Fixed quality scale and headroom relative to your hard limits. No candidate-pool min/max normalization.',reason:eligible?'Hard limits passed before scoring.':(row?.unknownFields?.length?'Missing evidence prevents ranking.':'A failed hard limit prevents ranking; soft weights cannot rescue it.')};
}

/** Change one objective; preserve the other two weights' ratio. Never changes hard eligibility. */
export function weightSensitivity(rows,constraints,weights=DEFAULT_WEIGHTS,objective='quality',values=[0,.2,.4,.6,.8,1]){
  if(!keys.includes(objective)||!validateWeights(weights))return [];
  const others=keys.filter(k=>k!==objective),denominator=others.reduce((s,k)=>s+weights[k],0);
  return values.filter(v=>finite(v)&&v>=0&&v<=1).map(value=>{
    const next={...weights,[objective]:value};for(const k of others)next[k]=(1-value)*(denominator?weights[k]/denominator:1/others.length);
    const ranked=rank(rows,constraints,next);
    return {objective,value,weights:next,winner:ranked[0]?.model.id||null,order:ranked.map(r=>r.model.id),scores:ranked.map(r=>({id:r.model.id,score:r.weightedScore*100})),eligibleCount:ranked.length};
  });
}
export function objectiveAblation(rows,constraints,weights=DEFAULT_WEIGHTS){
  return keys.map(omitted=>{const others=keys.filter(k=>k!==omitted),sum=others.reduce((s,k)=>s+weights[k],0);const next={quality:0,cost:0,latency:0};for(const k of others)next[k]=sum?weights[k]/sum:.5;const ranked=rank(rows,constraints,next);return {omitted,weights:next,winner:ranked[0]?.model.id||null,order:ranked.map(r=>r.model.id),scores:ranked.map(r=>({id:r.model.id,score:r.weightedScore*100})),note:'One soft objective removed; all hard constraints retained.'};});
}
export function dominanceExplanation(a,b){
  const comparable=[a,b].every(r=>r&&finite(r.monthlyCost)&&finite(r.estimatedLatency)&&finite(rowQuality(r)));
  if(!comparable)return {dominates:false,comparable:false,reasons:['At least one cost, quality or latency value is missing.']};
  const differences={cost:b.monthlyCost-a.monthlyCost,quality:rowQuality(a)-rowQuality(b),latency:b.estimatedLatency-a.estimatedLatency};
  const wins=keys.filter(k=>differences[k]>0),losses=keys.filter(k=>differences[k]<0),ties=keys.filter(k=>differences[k]===0);
  return {dominates:dominates(a,b),comparable:true,differences,wins,losses,ties,reasons:dominates(a,b)?['No worse in all three objectives and strictly better in '+wins.join(', ')+'.']:losses.length?['Trades off '+wins.join(', ')+' against worse '+losses.join(', ')+'.']:['Identical objective values; neither dominates.']};
}

const validRange=(low,high,value)=>finite(low)&&finite(high)&&finite(value)&&low<=value&&value<=high;
export function metricIntervals(row){
  const q=row.qualityEvidence||row.model.quality_evidence||{},l=row.model.latency_evidence||{},c=row.model.cost_evidence||{};
  const quality=!row.unknownFields?.includes('quality_scale')&&validRange(q.ci_low,q.ci_high,rowQuality(row))&&q.ci_low>=0&&q.ci_high<=100?{low:q.ci_low,high:q.ci_high,method:q.ci_method||'Supplied interval; confidence method unspecified',level:q.confidence_level||null}:null;
  const latency=validRange(l.response_ci_low,l.response_ci_high,row.estimatedLatency)&&l.response_ci_low>=0?{low:l.response_ci_low,high:l.response_ci_high,method:l.ci_method||'Supplied response interval',level:l.confidence_level||null}:null;
  const cost=validRange(c.ci_low,c.ci_high,row.monthlyCost)&&c.ci_low>=0?{low:c.ci_low,high:c.ci_high,method:c.method||'Supplied cost interval',level:c.confidence_level||null}:null;
  return {quality,latency,cost,complete:!!(quality&&latency&&cost),note:'Intervals are only those explicitly supplied for this scenario. No band is inferred from point estimates.'};
}
/** Conservative separation within supplied ranges, not a statistical significance test. */
export function intervalDominates(a,b){
  const ai=metricIntervals(a),bi=metricIntervals(b);
  if(!ai.complete||!bi.complete)return null;
  return ai.cost.high<=bi.cost.low&&ai.latency.high<=bi.latency.low&&ai.quality.low>=bi.quality.high&&(ai.cost.high<bi.cost.low||ai.latency.high<bi.latency.low||ai.quality.low>bi.quality.high);
}
export function uncertaintyReport(rows,constraints={}){
  const details=rows.map(row=>({id:row.model.id,row,intervals:metricIntervals(row)}));
  const complete=details.filter(d=>d.intervals.complete);
  // Offline sweep of worst-case candidate endpoints against best-case target endpoints.
  // A Fenwick maximum avoids an O(n²) uncertainty pass on large fully annotated catalogs.
  const candidateOrder=[...complete].sort((a,b)=>a.intervals.cost.high-b.intervals.cost.high);
  const targetOrder=[...complete].sort((a,b)=>a.intervals.cost.low-b.intervals.cost.low);
  const latencies=[...new Set(complete.map(d=>d.intervals.latency.high))].sort((a,b)=>a-b);
  const ranks=new Map(latencies.map((value,index)=>[value,index+1]));
  const tree=new Array(latencies.length+1).fill(null),dominatedBy=new Map();
  const better=(a,b)=>!a?b:!b?a:a.intervals.quality.low!==b.intervals.quality.low?(a.intervals.quality.low>b.intervals.quality.low?a:b):a.intervals.cost.high!==b.intervals.cost.high?(a.intervals.cost.high<b.intervals.cost.high?a:b):a.intervals.latency.high<=b.intervals.latency.high?a:b;
  const upperBound=value=>{let lo=0,hi=latencies.length;while(lo<hi){const mid=(lo+hi)>>1;if(latencies[mid]<=value)lo=mid+1;else hi=mid;}return lo;};
  let pointer=0;
  for(const target of targetOrder){
    while(pointer<candidateOrder.length&&candidateOrder[pointer].intervals.cost.high<=target.intervals.cost.low){const item=candidateOrder[pointer++];for(let i=ranks.get(item.intervals.latency.high);i<tree.length;i+=i&-i)tree[i]=better(tree[i],item);}
    let best=null;for(let i=upperBound(target.intervals.latency.low);i>0;i-=i&-i)best=better(best,tree[i]);
    if(best&&best!==target&&intervalDominates(best.row,target.row))dominatedBy.set(target.id,best.id);
  }
  return {method:'Conservative interval separation; no fabricated frontier confidence band.',complete:complete.length,total:rows.length,rows:details.map(d=>{
    const q=d.intervals.quality,l=d.intervals.latency,c=d.intervals.cost;
    const crossings=[];if(q&&finite(constraints.minQuality)&&q.low<constraints.minQuality&&q.high>=constraints.minQuality)crossings.push('quality');if(l&&finite(constraints.maxLatency)&&l.low<=constraints.maxLatency&&l.high>constraints.maxLatency)crossings.push('latency');if(c&&finite(constraints.budget)&&c.low<=constraints.budget&&c.high>constraints.budget)crossings.push('budget');
    const dominator=dominatedBy.get(d.id);
    return {id:d.id,intervals:d.intervals,crossings,status:!d.intervals.complete?'Incomplete uncertainty evidence':dominator?'Dominated across supplied intervals':'No separated dominator found',dominatedBy:dominator||null};
  })};
}

/** Closest-to-ideal heuristic after range normalization, not a uniquely determined mathematical knee. */
export function kneePoint(frontier){
  const rows=frontier.filter(r=>r.qualified&&finite(rowQuality(r))&&finite(r.monthlyCost)&&finite(r.estimatedLatency));
  if(!rows.length)return null;
  const values={quality:rows.map(rowQuality),cost:rows.map(r=>r.monthlyCost),latency:rows.map(r=>r.estimatedLatency)};
  const ranges=Object.fromEntries(keys.map(k=>[k,{min:Math.min(...values[k]),max:Math.max(...values[k])}]));
  const ranked=rows.map(row=>{const loss={};for(const k of keys){const v=k==='quality'?rowQuality(row):k==='cost'?row.monthlyCost:row.estimatedLatency;const r=ranges[k];loss[k]=r.max===r.min?0:k==='quality'?(r.max-v)/(r.max-r.min):(v-r.min)/(r.max-r.min);}return {id:row.model.id,distance:Math.hypot(...Object.values(loss)),normalizedLoss:loss};}).sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id));
  return {...ranked[0],method:'Range-normalized closest-to-ideal compromise (heuristic)',warning:'Depends on the frontier candidate pool and treats the three objectives equally. This does not replace weighted ranking or establish a unique knee.',alternatives:ranked};
}

export function constraintGapAnalysis(analysis,constraints){
  return (analysis?.evaluatedModels||[]).filter(r=>!r.qualified).map(row=>{
    const gaps=[];const r=row.relaxations;
    if(r.budget>0)gaps.push({constraint:'budget',current:constraints.budget,required:row.monthlyCost,delta:r.budget,unit:'USD / month'});
    if(r.quality>0)gaps.push({constraint:'minQuality',current:constraints.minQuality,required:rowQuality(row),delta:-r.quality,unit:'quality points'});
    if(r.latency>0)gaps.push({constraint:'maxLatency',current:constraints.maxLatency,required:row.estimatedLatency,delta:r.latency,unit:'seconds'});
    if(r.context>0)gaps.push({constraint:'requiredContext',current:constraints.requiredContext,required:row.model.context_window,delta:-r.context,unit:'tokens'});
    if(r.openWeights)gaps.push({constraint:'requiresOpenWeights',current:true,required:false,delta:null,unit:'policy choice'});
    for(const check of row.qualityChecks||[])if(check.status==='fail')gaps.push({constraint:'qualityMinimums.'+check.dimension,current:check.required,required:check.score,delta:-check.gap,unit:'quality points on '+check.scale});
    return {id:row.model.id,name:row.model.name,gaps,missingEvidence:[...row.unknownFields],nonRelaxableConstraints:[...(row.nonRelaxableConstraints||[])],changeCount:gaps.length,canQualifyByRelaxing:row.unknownFields.length===0&&!(row.nonRelaxableConstraints||[]).length};
  }).sort((a,b)=>a.missingEvidence.length-b.missingEvidence.length||a.changeCount-b.changeCount||a.name.localeCompare(b.name));
}
export function latencyBreakdown(model,workload){
  const w={...REALISM_DEFAULTS,...workload},mean=calculateLatency(model,w.avgResponseTokens,w),high=w.p95ResponseTokens?calculateLatency(model,w.p95ResponseTokens,w):null;
  if(model.latency_mode==='empirical_distribution'){
    const status=empiricalLatencyStatus(model,w.avgResponseTokens,w);
    return {mode:status.mode||'empirical_distribution',mean:status.mode==='queue_scenario'?status.value:status.summary?.mean??null,selectedStatistic:status.statistic||w.latencyStatistic||'mean',selectedValue:status.value,p50:status.mode==='queue_scenario'?null:status.summary?.p50??null,p95:status.mode==='queue_scenario'?null:status.summary?.p95??null,highOutputScenario:null,formula:status.mode==='queue_scenario'?'User-accepted M/M/c scenario mean = measured service mean + Erlang-C mean wait + explicit network offset.':'Empirical nearest-rank successful-response quantiles at an exactly matching accepted workload/load stratum.',components:status.components||{observedMeanSeconds:status.summary?.mean??null},inputs:status.scope||{},scopeMatches:status.valid,source:status.summary?.source||null,date:status.summary?.date||null,n:status.summary?.n||0,failed:status.summary?.failed??null,conditions:status.summary?.conditions||{},utilization:status.utilization??null,limitations:[status.reason,...(status.summary?.tailSampleWarning?[status.summary.tailSampleWarning]:[]),...(status.assumptions||status.summary?.limitations||[])]};
  }
  if(model.latency_mode==='observed_workload'){
    const status=observedLatencyStatus(model,w.avgResponseTokens,w),e=model.latency_evidence||{};
    return {mode:'observed_workload',mean,highOutputScenario:null,formula:'Recorded end-to-end mean for an explicitly accepted, exactly matching workload scope; no token-based extrapolation.',components:{observedMeanSeconds:mean},inputs:{...e.workload_scope},scopeMatches:status.valid,source:e.source||null,date:e.date||null,n:e.n||null,estimatedInFlight:mean!==null&&w.peakQps>0?w.peakQps*mean:null,limitations:[status.reason,'The recorded mean includes network and queue effects. Additional overhead is not added.','Null prompt percentiles and zero QPS/concurrency are explicit unknowns or unmodeled requirements, not evidence of capacity.','Changing response length, prompt-percentile assumptions, QPS or concurrency invalidates this accepted scope.','A mean is not a P95 or an SLA. Evaluate the workload distribution before making a tail-latency commitment.']};
  }
  return {mean,highOutputScenario:high,formula:'TTFT_ms / 1000 + output_tokens / decode_tokens_per_second + additional_network_ms / 1000 + additional_queue_ms / 1000',components:{ttftSeconds:finite(model.ttft_ms)?model.ttft_ms/1000:null,generationSeconds:model.output_tokens_per_second>0?w.avgResponseTokens/model.output_tokens_per_second:null,additionalNetworkSeconds:w.additionalNetworkMs/1000,additionalQueueSeconds:w.additionalQueueMs/1000},inputs:{meanOutputTokens:w.avgResponseTokens,highOutputTokens:w.p95ResponseTokens,promptP50Tokens:w.promptP50Tokens,promptP95Tokens:w.promptP95Tokens,peakQps:w.peakQps||0,concurrentUsers:w.concurrentUsers||0},estimatedInFlight:mean!==null&&w.peakQps>0?w.peakQps*mean:null,limitations:['A static single-request estimate, not a guaranteed P95 or peak-load SLA.','TTFT depends on prompt length, provider, load and caching. Prompt percentiles are recorded but do not adjust TTFT without a measured model.','Do not add network or queue overhead already included in the supplied TTFT.','Output tokens divided by total request wall time is not decode speed.','QPS × mean duration is a rough in-flight count; rate-limit and capacity data must be verified separately.']};
}

/** User-supplied task split and fallback probability. No claim that quality is additive or SLA assured. */
export function portfolioAnalysis(rows,workload,{primaryId,secondaryId,primaryShare=.7,fallbackRate=0}={}){
  if((workload.latencyStatistic||'mean')!=='mean')return {success:false,error:'Manual serial-fallback simulation requires mean latency. P50/P95 endpoints cannot be averaged or added into a routed mean or percentile; use mean mode or the optimizer without fallback.'};
  if(!finite(primaryShare)||primaryShare<0||primaryShare>1||!finite(fallbackRate)||fallbackRate<0||fallbackRate>1)return {success:false,error:'Traffic shares and fallback probability must be between 0 and 1.'};
  const a=rows.find(r=>r.model.id===primaryId),b=rows.find(r=>r.model.id===secondaryId);
  if(!a||!b||a===b||!a.qualified||!b.qualified)return {success:false,error:'Choose two distinct models that pass all hard limits with comparable evidence.'};
  const shares=[primaryShare,1-primaryShare],models=[a,b];
  const fixedKeys=['monthlyEvalCost','monthlyInfraCost','monthlyComplianceCost','monthlyOpsCost','fineTuneCost'];
  const usage=(row,factor)=>{const w={...workload,inputTokens:Math.round(workload.inputTokens*factor),outputTokens:Math.round(workload.outputTokens*factor),requests:Math.round((workload.requests||0)*factor)};for(const k of fixedKeys)w[k]=0;return costBreakdown(row.model,w).total;};
  const first=usage(a,shares[0]),second=usage(b,shares[1]),fallback=usage(b,shares[0]*fallbackRate);
  if([first,second,fallback].some(x=>x===null))return {success:false,error:'Pricing needed for the traffic split is incomplete.'};
  const fixed=fixedKeys.filter(k=>k!=='fineTuneCost').reduce((s,k)=>s+(workload[k]||0),0)+(workload.fineTuneCost||0)/(workload.amortizationMonths||12);
  return {success:true,primaryId,secondaryId,primaryShare,fallbackRate,monthlyCost:first+second+fallback+fixed,components:{primary:first,secondary:second,fallback,fixed},expectedSerialLatency:shares[0]*(a.estimatedLatency+fallbackRate*b.estimatedLatency)+shares[1]*b.estimatedLatency,worstFallbackPathLatency:a.estimatedLatency+b.estimatedLatency,quality:null,assumptions:['Fixed costs counted once. Failed primary attempts assumed fully billed.','Secondary fallback uses the same token mix; actual retry prompts can be longer.','Fallback runs serially after a failed primary attempt.','Quality of routed traffic is unknown until the routing policy is evaluated on representative labeled tasks.','This is a cost and latency planning simulation, not live routing.']};
}

/** Safe incremental reuse: exact serialized input signatures prevent mutation-based stale caches.
 * Weight-only edits reuse evaluation/Pareto and recompute score/order. Constraint or evidence edits recompute.
 */
export function createCalculator(){
  let baseSignature=null,weightSignature=null,base=null,last=null;
  return (models,constraints,workload,weights=DEFAULT_WEIGHTS)=>{
    const signature=JSON.stringify([models,constraints,workload]),ws=JSON.stringify(weights);
    if(signature===baseSignature&&ws===weightSignature&&last)return {...last,cache:'unchanged'};
    if(signature===baseSignature&&base?.success&&validateWeights(weights)){
      const evaluatedModels=base.evaluatedModels.map(row=>({...row,weightedScore:calculateWeightedScore(row,constraints,weights)}));
      const byId=new Map(evaluatedModels.map(row=>[row.model.id,row]));
      last={...base,evaluatedModels,qualifiedModels:evaluatedModels.filter(r=>r.qualified),rankedModels:evaluatedModels.filter(r=>r.qualified).sort((a,b)=>b.weightedScore-a.weightedScore),unqualifiedModels:evaluatedModels.filter(r=>!r.qualified),unknownModels:evaluatedModels.filter(r=>r.unknownFields.length),paretoFrontier:base.paretoFrontier.map(r=>byId.get(r.model.id)),cache:'weights'};
    }else{base=runCalculator(models,constraints,workload,weights);baseSignature=signature;last={...base,cache:'full'};}
    weightSignature=ws;return last;
  };
}

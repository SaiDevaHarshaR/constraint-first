import {tariffErrors,tariffMismatch,priceLine} from './tariffs.js';
import {methodErrors, comparabilityGate, scienceScore} from './decision-science.js';
/* Constraint-first arithmetic. Unknown measurements never become zeroes. */
import { empiricalLatencyStatus, latencyProfilesErrors, queueScenarioErrors } from './latency.js';
import { validateEvidencePolicy, evaluateEvidenceReadiness } from './evidence.js';
export const DEFAULT_WEIGHTS = Object.freeze({ quality: 0.4, cost: 0.3, latency: 0.3 });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const nonnegative = value => finite(value) && value >= 0;
const positive = value => finite(value) && value > 0;
const quality = value => nonnegative(value) && value <= 100;
const context = value => Number.isSafeInteger(value) && value > 0;
const ownObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const moneyFormatter = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
const numberFormatter = new Intl.NumberFormat('en-US', {maximumFractionDigits:2});
const dollars = value => '$' + moneyFormatter.format(value);
const number = value => numberFormatter.format(value);

export function validateConstraints(constraints) {
  if (!ownObject(constraints)) return ['Provide your constraints.'];
  const errors = [];
  if (!positive(constraints.budget)) errors.push('Monthly budget must be a positive number.');
  if (!quality(constraints.minQuality)) errors.push('Minimum quality must be a number from 0 to 100.');
  if (!positive(constraints.maxLatency)) errors.push('Response limit must be a positive number of seconds.');
  if (!context(constraints.requiredContext)) errors.push('Required context must be a positive whole number of tokens.');
  if (constraints.qualityScale !== undefined && (typeof constraints.qualityScale !== 'string' || constraints.qualityScale.length > 120)) errors.push('Evaluation scale must be at most 120 characters.');
  if (constraints.qualityDimension !== undefined && (typeof constraints.qualityDimension !== 'string' || !/^[a-zA-Z0-9 _.-]{0,80}$/.test(constraints.qualityDimension))) errors.push('Quality dimension must be a simple name, at most 80 characters.');
  if(constraints.qualityMinimums!==undefined){
    if(!ownObject(constraints.qualityMinimums))errors.push('Quality minimums must be a map of dimension requirements.');
    else{
      if(Object.keys(constraints.qualityMinimums).length>20)errors.push('Use at most 20 simultaneous quality minimums.');
      for(const [dimension,requirement]of Object.entries(constraints.qualityMinimums)){
        if(!/^[a-zA-Z0-9 _.-]{1,80}$/.test(dimension)||['__proto__','constructor','prototype'].includes(dimension))errors.push('Invalid minimum-quality dimension name.');
        if(!ownObject(requirement)||!quality(requirement.min)||typeof requirement.scale!=='string'||!requirement.scale.trim()||requirement.scale.length>120)errors.push('Every dimension minimum needs a 0–100 minimum and an explicit common evaluation scale.');
      }
    }
  }
  if (typeof constraints.requiresOpenWeights !== 'boolean') errors.push('Open-weights preference must be true or false.');
  if (constraints.evidencePolicy !== undefined) errors.push(...validateEvidencePolicy(constraints.evidencePolicy));
  errors.push(...methodErrors(constraints.decisionMethod));
  return errors;
}

export function validateWorkload(workload) {
  if (!ownObject(workload)) return ['Provide your monthly workload.'];
  const errors = [];
  if (!Number.isSafeInteger(workload.inputTokens) || workload.inputTokens < 0) errors.push('Monthly input tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.outputTokens) || workload.outputTokens < 0) errors.push('Monthly output tokens must be a non-negative whole number.');
  if (!Number.isSafeInteger(workload.avgResponseTokens) || workload.avgResponseTokens <= 0) errors.push('Average response tokens must be a positive whole number.');
  for (const key of ['requests','extraInputPerRequest','concurrentUsers']) {
    if (workload[key] !== undefined && (!Number.isSafeInteger(workload[key]) || workload[key] < 0)) errors.push(key + ' must be a non-negative whole number.');
  }
  for (const key of ['cacheReadPct','cacheWritePct','batchPct','retryPct']) {
    if (workload[key] !== undefined && (!nonnegative(workload[key]) || workload[key] > 100)) errors.push(key + ' must be between 0 and 100.');
  }
  for (const key of ['peakQps','extraFeePerRequest','monthlyEvalCost','monthlyInfraCost','monthlyComplianceCost','monthlyOpsCost','fineTuneCost','additionalNetworkMs','additionalQueueMs']) if (workload[key] !== undefined && !nonnegative(workload[key])) errors.push(key + ' must be non-negative.');
  if ((workload.cacheReadPct || 0) + (workload.cacheWritePct || 0) > 100) errors.push('Cache read and write shares cannot exceed 100% of realtime input.');
  if ((workload.extraInputPerRequest || workload.extraFeePerRequest) && !workload.requests) errors.push('Enter monthly requests to estimate per-request overhead.');
  if (workload.amortizationMonths !== undefined && (!Number.isSafeInteger(workload.amortizationMonths) || workload.amortizationMonths < 1 || workload.amortizationMonths > 120)) errors.push('Fine-tune amortization must be 1–120 whole months.');
  if (workload.volumeMultiplier !== undefined && (!positive(workload.volumeMultiplier) || workload.volumeMultiplier > 100)) errors.push('Volume multiplier must be greater than zero and at most 100.');
  if (workload.negotiatedDiscountPct !== undefined && (!nonnegative(workload.negotiatedDiscountPct) || workload.negotiatedDiscountPct > 100)) errors.push('Negotiated usage discount must be 0–100 percent.');
  for (const key of ['p95ResponseTokens','promptP50Tokens','promptP95Tokens']) if (workload[key] != null && (!Number.isSafeInteger(workload[key]) || workload[key] <= 0)) errors.push(key + ' must be a positive whole number when supplied.');
  if (workload.promptP50Tokens != null && workload.promptP95Tokens != null && workload.promptP50Tokens > workload.promptP95Tokens) errors.push('Prompt P95 must not be below prompt P50.');
  if(workload.latencyStatistic!==undefined&&!['mean','p50','p95'].includes(workload.latencyStatistic))errors.push('Latency statistic must be mean, p50, or p95.');
  if(workload.latencyProfileId!=null&&(typeof workload.latencyProfileId!=='string'||!workload.latencyProfileId.trim()||workload.latencyProfileId.length>200))errors.push('Latency profile ID must be non-empty text of at most 200 characters.');
  if(workload.queueScenario!==undefined)errors.push(...queueScenarioErrors(workload.queueScenario));
  return errors;
}

export function validateWeights(weights) {
  return ownObject(weights)
    && [weights.quality, weights.cost, weights.latency].every(value => finite(value) && value >= 0 && value <= 1)
    && Math.abs(weights.quality + weights.cost + weights.latency - 1) <= 1e-6;
}

/** For a custom model form, require complete estimates; registry imports may use allowUnknown. */
export function validateModel(model, { allowUnknown = false } = {}) {
  if (!ownObject(model)) return ['Model must be an object.'];
  const errors = [];
  if (typeof model.id !== 'string' || !model.id.trim()) errors.push('Model ID is required.');
  if (typeof model.name !== 'string' || !model.name.trim()) errors.push('Model name is required.');
  const checks = [
    ['input_price_per_million', nonnegative, 'Input price must be a non-negative number.'],
    ['output_price_per_million', nonnegative, 'Output price must be a non-negative number.'],
    ['quality_score', quality, 'Quality score must be a number from 0 to 100.'],
    ['ttft_ms', nonnegative, 'Time to first token must be a non-negative number of milliseconds.'],
    ['output_tokens_per_second', positive, 'Output speed must be a positive number of tokens per second.'],
    ['context_window', context, 'Context window must be a positive whole number of tokens.'],
    ['open_weights', value => typeof value === 'boolean', 'Open weights must be true or false.']
  ];
  for (const [key, valid, message] of checks) {
    if(['observed_workload','empirical_distribution'].includes(model.latency_mode)&&['ttft_ms','output_tokens_per_second'].includes(key)&&model[key]==null)continue;
    if (allowUnknown && (model[key] === null || model[key] === undefined)) continue;
    if (!valid(model[key])) errors.push(message);
  }
  for (const key of ['cached_read_price_per_million','cached_write_price_per_million','batch_input_price_per_million','batch_output_price_per_million','request_price_usd']) if (model[key] != null && !nonnegative(model[key])) errors.push(key + ' must be non-negative.');
  const evidence=(value,label)=>{
    if(value==null)return;
    if(!ownObject(value)){errors.push(label+' must be an object, not an array or scalar.');return;}
    for(const key of ['scale','source','source_url','method','date','kind','ci_method','throughput_kind','conditions','model_id','endpoint','requested_model','reviewed_by','review_id','review_status'])if(value[key]!=null&&(typeof value[key]!=='string'||value[key].length>6000))errors.push(label+'.'+key+' must be text.');
    for(const key of ['ci_low','ci_high','response_ci_low','response_ci_high'])if(value[key]!=null&&!nonnegative(value[key]))errors.push(label+'.'+key+' must be finite and non-negative.');
    for(const pair of [['ci_low','ci_high'],['response_ci_low','response_ci_high']])if(value[pair[0]]!=null&&value[pair[1]]!=null&&value[pair[0]]>value[pair[1]])errors.push(label+' interval bounds must be ordered.');
    if(value.n!=null&&(!Number.isSafeInteger(value.n)||value.n<=0))errors.push(label+' sample size must be a positive integer.');
    if(value.confidence_level!=null&&(!positive(value.confidence_level)||value.confidence_level>=1))errors.push(label+' confidence level must be greater than zero and below one.');
    if(value.confidence!=null&&typeof value.confidence!=='string'&&(!positive(value.confidence)||value.confidence>=1))errors.push(label+' confidence must be descriptive text or a probability strictly between zero and one.');
  };
  for(const key of ['quality_evidence','latency_evidence','cost_evidence'])evidence(model[key],key);
  if(model.latency_mode!=null&&!['parametric','observed_workload','empirical_distribution'].includes(model.latency_mode))errors.push('Latency mode must be parametric, observed_workload, or empirical_distribution.');
  if(model.latency_mode==='observed_workload')errors.push(...observedLatencyEvidenceErrors(model.latency_evidence));
  if(model.latency_profiles!=null||model.latency_mode==='empirical_distribution')errors.push(...latencyProfilesErrors(model.latency_profiles));
  if(model.quality_dimensions!=null){
    if(!ownObject(model.quality_dimensions))errors.push('Quality dimensions must be an object.');
    else{
      if(Object.keys(model.quality_dimensions).length>20)errors.push('Use at most 20 quality dimensions.');
      for(const [dimension,entry]of Object.entries(model.quality_dimensions)){
        if(!/^[a-zA-Z0-9 _.-]{1,80}$/.test(dimension)||['__proto__','constructor','prototype'].includes(dimension))errors.push('Invalid quality dimension name.');
        if(!ownObject(entry)){errors.push('Each quality dimension must be an object.');continue;}
        if(!(allowUnknown&&entry.score==null)&&!quality(entry.score))errors.push('Dimension score must be between 0 and 100.');
        evidence(entry.evidence,'Dimension evidence');
      }
    }
  }
  if(model.volume_tariff!=null)errors.push(...tariffErrors(model.volume_tariff));
  if(model.raw_pricing!=null&&(!ownObject(model.raw_pricing)||(model.raw_pricing.overrides!=null&&(!Array.isArray(model.raw_pricing.overrides)||!model.raw_pricing.overrides.every(ownObject)))))errors.push('Raw pricing must be an object with an array of override objects.');
  return errors;
}

// All shares describe billed token volume, not cache-hit probability per request.
export const COST_DEFAULTS = Object.freeze({requests:0, extraInputPerRequest:0, cacheReadPct:0, cacheWritePct:0, batchPct:0, retryPct:0, extraFeePerRequest:0, peakQps:0, concurrentUsers:0});
export const REALISM_DEFAULTS = Object.freeze({monthlyEvalCost:0, monthlyInfraCost:0, monthlyComplianceCost:0, monthlyOpsCost:0, fineTuneCost:0, amortizationMonths:12, volumeMultiplier:1, negotiatedDiscountPct:0, additionalNetworkMs:0, additionalQueueMs:0, p95ResponseTokens:null, promptP50Tokens:null, promptP95Tokens:null});
export function costBreakdown(model, workload) {
  const w = {...COST_DEFAULTS, ...REALISM_DEFAULTS, ...workload};
  const attempts = 1 + w.retryPct / 100;
  const volume = w.volumeMultiplier;
  const input = (w.inputTokens + w.requests*w.extraInputPerRequest)*attempts*volume;
  const output = w.outputTokens*attempts*volume;
  const batch = w.batchPct/100, read = w.cacheReadPct/100, write = w.cacheWritePct/100;
  const missing = [], components = {};
  const declaredCurrency=model.pricing_currency??model.currency??'USD';
  if(declaredCurrency!=='USD')return {total:null,components,missing:['currency / FX unknown: the scalar prices are declared in '+String(declaredCurrency)+'. Apply a reviewed conversion profile and explicitly record USD pricing before comparison.'],billedInput:input,billedOutput:output,billedRequests:w.requests*attempts*volume,usageSubtotal:null,usageDiscount:null,currency:null,targetCurrency:'USD',declaredCurrency,assumptions:{conversion:'No exchange rate is inferred.'}};
  if(model.raw_pricing?.overrides!=null&&!Array.isArray(model.raw_pricing.overrides))missing.push('invalid conditional pricing metadata');
  if(Array.isArray(model.raw_pricing?.overrides)&&model.raw_pricing.overrides.length&&model.pricing_override!==true)missing.push('conditional pricing: apply a reviewed fixed-rate regional/context profile before estimating monthly spend');
  const tariff=model.volume_tariff;
  const tariffProblem=tariffMismatch(model,tariff);if(tariffProblem)missing.push(tariffProblem);
  const bill = (key, tokens, price, divisor=1e6) => {
    if (tokens===0) { components[key]=0; return; }
    const rule=tariffProblem?null:tariff?.lines?.[key];
    if (!rule&&!nonnegative(price)) { missing.push(key); return; }
    const amount = rule?priceLine(rule,tokens/divisor):tokens/divisor*price;
    if (!nonnegative(amount)) missing.push(key); else components[key]=amount;
  };
  // Cache assumptions apply only to realtime input. Batch cache discounts are not assumed.
  bill('realtime input', input*(1-batch)*Math.max(0,1-read-write), model.input_price_per_million);
  bill('cached input read', input*(1-batch)*read, model.cached_read_price_per_million);
  bill('cached input write', input*(1-batch)*write, model.cached_write_price_per_million);
  bill('realtime output', output*(1-batch), model.output_price_per_million);
  bill('batch input', input*batch, model.batch_input_price_per_million);
  bill('batch output', output*batch, model.batch_output_price_per_million);
  const hasRequestFee=model.request_price_usd > 0||(!tariffProblem&&tariff?.lines?.['listed request fees']?.brackets?.some(x=>x.price>0));
  if (hasRequestFee && !w.requests) missing.push('monthly requests (provider request fee)');
  if (hasRequestFee && batch > 0) missing.push('batch request fee (not modeled)');
  bill('listed request fees', w.requests*attempts*volume, nonnegative(model.request_price_usd) ? model.request_price_usd : 0, 1);
  bill('additional fees', w.requests*attempts*volume, w.extraFeePerRequest, 1);
  const usageSubtotal = Object.entries(components).filter(([key])=> !['listed request fees','additional fees'].includes(key)).reduce((sum,[,amount])=>sum+amount,0);
  if(tariff&&!tariffProblem&&w.negotiatedDiscountPct>0)missing.push('volume tariff plus negotiated discount: remove the extra discount to avoid double counting');
  const usageDiscount = usageSubtotal*w.negotiatedDiscountPct/100;
  components['negotiated usage discount'] = usageDiscount === 0 ? 0 : -usageDiscount;
  components['monthly evaluation'] = w.monthlyEvalCost;
  components['monthly infrastructure'] = w.monthlyInfraCost;
  components['monthly compliance'] = w.monthlyComplianceCost;
  components['monthly operations'] = w.monthlyOpsCost;
  components['amortized fine-tuning'] = w.fineTuneCost/w.amortizationMonths;
  const total = Object.values(components).reduce((a,b)=>a+b,0);
  return {total: missing.length || !finite(total) || total<0 ? null : total, components, missing, billedInput:input, billedOutput:output, billedRequests:w.requests*attempts*volume, usageSubtotal, usageDiscount, currency:'USD', ...(tariff?{volume_tariff:tariff,tariff_applied:!tariffProblem}:{}), assumptions:{cacheShares:'Shares of realtime INPUT TOKEN volume, not per-request hit rates',discount:'User-supplied discount applies only to token usage',retry:'Extra attempts billed at the same token mix',region:model.pricing_region||null,requestFees:nonnegative(model.request_price_usd)?'Explicit supplied rate':'No per-request fee assumed; verify provider terms'}};
}
export function calculateCost(model, inputTokens, outputTokens, assumptions={}) {
  // Preserve unknown baseline price semantics, even with zero volume.
  if (!nonnegative(model.input_price_per_million) || !nonnegative(model.output_price_per_million)) return null;
  return costBreakdown(model, {...assumptions,inputTokens,outputTokens}).total;
}
export function sensitivityCosts(model, workload, factors=[.8,1,1.2]) {
  return factors.map(factor=>({factor, cost:calculateCost(model,Math.round(workload.inputTokens*factor),Math.round(workload.outputTokens*factor),{...workload,requests:Math.round((workload.requests||0)*factor)})}));
}
export const LATENCY_SCOPE_KEYS=Object.freeze(['avgResponseTokens','promptP50Tokens','promptP95Tokens','peakQps','concurrentUsers']);
export function observedLatencyEvidenceErrors(e){
  const errors=[];
  if(!ownObject(e))return ['Observed latency evidence must be an object.'];
  if(e.kind!=='observed_workload')errors.push('Observed latency evidence needs kind observed_workload.');
  if(!positive(e.mean_response_seconds))errors.push('Observed mean response time must be positive.');
  if(!Number.isSafeInteger(e.n)||e.n<1)errors.push('Observed latency sample count must be a positive integer.');
  if(typeof e.source!=='string'||!e.source.trim())errors.push('Observed latency needs its measurement source.');
  if(typeof e.date!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(e.date)||!finite(Date.parse(e.date)))errors.push('Observed latency needs a valid measurement date.');
  const scope=e.workload_scope;
  if(!ownObject(scope)||!LATENCY_SCOPE_KEYS.every(key=>Object.hasOwn(scope,key)))errors.push('Observed latency needs an explicit, complete workload scope.');
  else{
    if(!Number.isSafeInteger(scope.avgResponseTokens)||scope.avgResponseTokens<=0)errors.push('Observed workload scope needs a positive average response token count.');
    for(const key of ['promptP50Tokens','promptP95Tokens'])if(scope[key]!==null&&(!Number.isSafeInteger(scope[key])||scope[key]<=0))errors.push('Observed '+key+' must be a positive whole number or explicitly null.');
    if(!nonnegative(scope.peakQps))errors.push('Observed peak QPS scope must be non-negative.');
    if(!Number.isSafeInteger(scope.concurrentUsers)||scope.concurrentUsers<0)errors.push('Observed concurrency scope must be a non-negative whole number.');
    if(scope.promptP50Tokens!==null&&scope.promptP95Tokens!==null&&scope.promptP50Tokens>scope.promptP95Tokens)errors.push('Observed prompt P50 cannot exceed prompt P95.');
  }
  return errors;
}
export function observedLatencyStatus(model,outputTokens,assumptions={}){
  if((assumptions.latencyStatistic||'mean')!=='mean')return {valid:false,value:null,reason:'This scoped observation supplies only a mean. A P50/P95 limit needs an empirical response distribution.',mismatchedFields:['latencyStatistic']};
  if(assumptions.queueScenario?.enabled===true)return {valid:false,value:null,reason:'End-to-end observed means cannot be used as service times in a queue extrapolation. Supply service-only measured samples.',mismatchedFields:['queueScenario']};
  const e=model.latency_evidence,errors=observedLatencyEvidenceErrors(e);
  if(errors.length)return {valid:false,value:null,reason:errors.join(' '),mismatchedFields:[]};
  const current={avgResponseTokens:outputTokens,promptP50Tokens:assumptions.promptP50Tokens??null,promptP95Tokens:assumptions.promptP95Tokens??null,peakQps:assumptions.peakQps??0,concurrentUsers:assumptions.concurrentUsers??0};
  const mismatchedFields=LATENCY_SCOPE_KEYS.filter(key=>e.workload_scope[key]!==current[key]);
  if(mismatchedFields.length)return {valid:false,value:null,reason:'Observed latency is scoped to a different workload ('+mismatchedFields.join(', ')+'). Re-measure or explicitly review and accept a new scope; no extrapolation is performed.',mismatchedFields};
  if((assumptions.additionalNetworkMs??0)!==0||(assumptions.additionalQueueMs??0)!==0)return {valid:false,value:null,reason:'Observed end-to-end latency already includes request network and queue effects. Set additional network/queue overhead to zero to use it.',mismatchedFields:['additionalNetworkMs','additionalQueueMs']};
  return {valid:true,value:e.mean_response_seconds,reason:'Observed end-to-end mean, explicitly accepted for this exact workload scope. It is not a P95, capacity guarantee, or decode-speed estimate.',mismatchedFields:[],scope:{...e.workload_scope}};
}
export function calculateLatency(model, outputTokens, assumptions={}) {
  if(model.latency_mode==='empirical_distribution')return empiricalLatencyStatus(model,outputTokens,assumptions).value;
  if(model.latency_mode==='observed_workload')return observedLatencyStatus(model,outputTokens,assumptions).value;
  if((assumptions.latencyStatistic||'mean')!=='mean'||assumptions.queueScenario?.enabled===true)return null;
  if(model.latency_mode!=null&&model.latency_mode!=='parametric')return null;
  if (!nonnegative(model.ttft_ms) || !positive(model.output_tokens_per_second) || !nonnegative(outputTokens)) return null;
  // Observed total wall-time throughput is not decode throughput.
  if (['wall_time','end_to_end','tokens_over_wall_time'].includes(model.latency_evidence?.throughput_kind)) return null;
  const result = model.ttft_ms / 1000 + outputTokens / model.output_tokens_per_second + (assumptions.additionalNetworkMs||0)/1000 + (assumptions.additionalQueueMs||0)/1000;
  return finite(result) ? result : null;
}

export function modelQuality(model, constraints={}) {
  const dimension = constraints.qualityDimension || 'overall';
  if (dimension === 'overall') return {score:quality(model.quality_score)?model.quality_score:null,evidence:ownObject(model.quality_evidence)?model.quality_evidence:{},dimension};
  const entry = ownObject(model.quality_dimensions) && Object.hasOwn(model.quality_dimensions,dimension) ? model.quality_dimensions[dimension] : null;
  return {score:ownObject(entry)&&quality(entry.score)?entry.score:null,evidence:ownObject(entry?.evidence)?entry.evidence:{},dimension};
}
export const rowQuality = row => row.effectiveQuality === undefined ? row.model.quality_score : row.effectiveQuality;

/** Every hard dimension has its own score and explicitly named evaluation scale.
 * No averaging across dimensions and no rescue by the selected ranking objective. */
export function qualityMinimumChecks(model,constraints={}) {
  if(!ownObject(constraints.qualityMinimums))return [];
  return Object.entries(constraints.qualityMinimums).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([dimension,requirement])=>{
    const {score,evidence}=modelQuality(model,{qualityDimension:dimension}),scale=ownObject(requirement)?requirement.scale:null,required=ownObject(requirement)?requirement.min:null;
    const status=!quality(score)||!quality(required)||evidence.discovery_only===true?'missing':typeof scale!=='string'||!scale.trim()||evidence.scale!==scale?'scale_mismatch':score<required?'fail':'pass';
    return {dimension,required,score,scale,observedScale:typeof evidence.scale==='string'?evidence.scale:null,status,gap:['pass','fail'].includes(status)?Math.max(0,required-score):null};
  });
}


export function dominates(a, b) {
  const qa=rowQuality(a), qb=rowQuality(b);
  return nonnegative(a.monthlyCost) && nonnegative(b.monthlyCost)
    && nonnegative(a.estimatedLatency) && nonnegative(b.estimatedLatency)
    && quality(qa) && quality(qb)
    && a.monthlyCost <= b.monthlyCost && a.estimatedLatency <= b.estimatedLatency && qa >= qb
    && (a.monthlyCost < b.monthlyCost || a.estimatedLatency < b.estimatedLatency || qa > qb);
}

/** Three-objective exact Pareto scan: sort cost/latency asc, quality desc; Fenwick prefix maxima.
 * Identical triples are queried as a group before insertion, retaining ties. O(n log n), O(n) memory.
 * Original input order is preserved. Missing numeric objectives are never a Pareto option.
 */
export function getParetoFrontier(models) {
  const rows=models.filter(r=>nonnegative(r.monthlyCost)&&nonnegative(r.estimatedLatency)&&quality(rowQuality(r)));
  if(rows.length<2)return rows;
  const latencies=[...new Set(rows.map(r=>r.estimatedLatency))].sort((a,b)=>a-b);
  const ranks=new Map(latencies.map((v,i)=>[v,i+1]));
  const tree=new Float64Array(latencies.length+1); tree.fill(-Infinity);
  const query=i=>{let best=-Infinity;for(;i>0;i-=i&-i)best=Math.max(best,tree[i]);return best;};
  const update=(i,value)=>{for(;i<tree.length;i+=i&-i)tree[i]=Math.max(tree[i],value);};
  const sorted=[...rows].sort((a,b)=>a.monthlyCost-b.monthlyCost||a.estimatedLatency-b.estimatedLatency||rowQuality(b)-rowQuality(a));
  const kept=new Set();
  for(let i=0;i<sorted.length;){
    const row=sorted[i], q=rowQuality(row), rank=ranks.get(row.estimatedLatency);let end=i+1;
    while(end<sorted.length&&sorted[end].monthlyCost===row.monthlyCost&&sorted[end].estimatedLatency===row.estimatedLatency&&rowQuality(sorted[end])===q)end++;
    if(query(rank)<q)for(let j=i;j<end;j++)kept.add(sorted[j]);
    update(rank,q);i=end;
  }
  return rows.filter(r=>kept.has(r));
}

export function calculateWeightedScore(row, constraints, weights = DEFAULT_WEIGHTS) {
  if (!row.qualified) return null;
  if(constraints.decisionMethod && constraints.decisionMethod.method!=='linear')return scienceScore(row,constraints,weights);
  return rowQuality(row) / 100 * weights.quality
    + (1 - row.monthlyCost / constraints.budget) * weights.cost
    + (1 - row.estimatedLatency / constraints.maxLatency) * weights.latency;
}

export function evaluateModel(model, constraints, inputTokens, outputTokens, avgResponseTokens, assumptions={}) {
  const breakdown = costBreakdown(model,{...assumptions,inputTokens,outputTokens});
  const monthlyCost = nonnegative(model.input_price_per_million) && nonnegative(model.output_price_per_million) ? breakdown.total : null;
  const observedMode=model.latency_mode==='observed_workload';
  const empiricalMode=model.latency_mode==='empirical_distribution';
  const latencyObservation=observedMode?observedLatencyStatus(model,avgResponseTokens,assumptions):null;
  const latencyDistribution=empiricalMode?empiricalLatencyStatus(model,avgResponseTokens,assumptions):null;
  let estimatedLatency = empiricalMode?latencyDistribution.value:observedMode?latencyObservation.value:calculateLatency(model, avgResponseTokens, assumptions);
  const qualityInfo = modelQuality(model,constraints);
  let effectiveQuality = qualityInfo.score;
  const qualityEvidence = qualityInfo.evidence;
  const evidenceReadiness=constraints.evidencePolicy?evaluateEvidenceReadiness(model,constraints,{...assumptions,inputTokens,outputTokens,avgResponseTokens},constraints.evidencePolicy,undefined,{latencyStatus:latencyDistribution}):null;
  const conservative=constraints.evidencePolicy?.useConservativeBounds===true;
  const pointEstimates={quality:effectiveQuality,latency:estimatedLatency};
  if(conservative){effectiveQuality=evidenceReadiness?.conservative.quality??null;estimatedLatency=evidenceReadiness?.conservative.latency??null;}
  const unknownFields = [];
  const failedConstraints = [];
  const explanations = [];
  const nonRelaxableConstraints=[];
  if(evidenceReadiness&&constraints.evidencePolicy.mode==='strict'&&!evidenceReadiness.ready){
    failedConstraints.push('Evidence');unknownFields.push('evidence_policy');nonRelaxableConstraints.push('Evidence');
    explanations.push('Strict evidence requirements are not met. '+evidenceReadiness.reasons.map(r=>r.detail).join(' '));
  }
  if(conservative)explanations.push('Conservative evidence bounds are active: quality uses the recorded lower confidence bound and response latency the matching upper bound. Missing or incompatible bounds prevent ranking. These are evidence intervals, not an SLA.');
  if(['expired','retired','withdrawn'].includes(model.lifecycle_status)){failedConstraints.push('Availability');nonRelaxableConstraints.push('Availability');explanations.push('The supplied catalog snapshot marks this endpoint '+model.lifecycle_status+'. Refresh or replace the endpoint; changing budget or quality does not restore availability.');}
  else if(['expiration_announced','announced_deprecation'].includes(model.lifecycle_status))explanations.push('This catalog snapshot announces a future endpoint expiration'+(model.expiration_date?' ('+model.expiration_date+')':'')+'. Verify your rollout horizon.');
  if (!nonnegative(model.input_price_per_million)) unknownFields.push('input_price_per_million');
  if (!nonnegative(model.output_price_per_million)) unknownFields.push('output_price_per_million');
  if (!quality(effectiveQuality)) unknownFields.push('quality_score');
  if (constraints.qualityScale && qualityEvidence.scale !== constraints.qualityScale) unknownFields.push('quality_scale');
  if (qualityEvidence.discovery_only === true) {unknownFields.push('published_protocol_unverified');explanations.push('Published association is for discovery only. Validate the underlying metric, protocol and endpoint on a representative workload.');}
  if (!observedMode&&!empiricalMode&&!nonnegative(model.ttft_ms)) unknownFields.push('ttft_ms');
  if (!observedMode&&!empiricalMode&&!positive(model.output_tokens_per_second)) unknownFields.push('output_tokens_per_second');
  if (!context(model.context_window)) unknownFields.push('context_window');
  if (constraints.requiresOpenWeights && typeof model.open_weights !== 'boolean') unknownFields.push('open_weights');
  if (monthlyCost === null && nonnegative(model.input_price_per_million) && nonnegative(model.output_price_per_million)) unknownFields.push('monthlyCost');
  if (estimatedLatency === null && (observedMode || empiricalMode || (nonnegative(model.ttft_ms) && positive(model.output_tokens_per_second)))) unknownFields.push('estimatedLatency');
  const qualityChecks=qualityMinimumChecks(model,constraints).map(check=>{
    if(!conservative)return check;
    const bound=evidenceReadiness?.conservative.dimensions[check.dimension]??null;
    if(!quality(bound))return {...check,pointScore:check.score,score:null,status:'missing',gap:null};
    return {...check,pointScore:check.score,score:bound,status:check.status==='scale_mismatch'?'scale_mismatch':bound<check.required?'fail':'pass',gap:check.status==='scale_mismatch'?null:Math.max(0,check.required-bound)};
  });
  for(const check of qualityChecks){
    if(check.status==='missing'){unknownFields.push('quality_dimensions.'+check.dimension);explanations.push(check.dimension+' quality is missing; its hard minimum of '+check.required+' requires evidence on '+check.scale+'.');}
    else if(check.status==='scale_mismatch'){unknownFields.push('quality_dimensions.'+check.dimension+'.scale');explanations.push(check.dimension+' quality evidence does not match required evaluation scale '+check.scale+'.');}
    else if(check.status==='fail'){failedConstraints.push('quality:'+check.dimension);explanations.push(check.dimension+' quality is '+number(check.gap)+' points below its hard minimum on '+check.scale+'.');}
    else explanations.push('Meets '+check.dimension+' quality minimum ('+number(check.score)+' ≥ '+number(check.required)+', '+check.scale+').');
  }

  if (monthlyCost === null) explanations.push('Monthly cost is unknown: ' + (breakdown.missing.length ? breakdown.missing.join(', ') : 'add valid input and output prices') + '.');
  else if (monthlyCost > constraints.budget) {
    failedConstraints.push('Budget');
    explanations.push(`Exceeds your monthly budget by ${dollars(monthlyCost - constraints.budget)}.`);
  } else explanations.push(`${dollars(constraints.budget - monthlyCost)} remains in your monthly budget.`);

  if (unknownFields.includes('quality_scale')) explanations.push('Quality evidence does not match the requested evaluation scale.');
  if (unknownFields.includes('quality_scale')||unknownFields.includes('published_protocol_unverified')) { /* Not comparable or verified; never report a quality pass. */ }
  else if (!quality(effectiveQuality)) explanations.push('Quality is unknown: add a score on the same 0–100 evaluation scale.');
  else if (effectiveQuality < constraints.minQuality) {
    failedConstraints.push('minQuality');
    explanations.push(`Falls short of minimum quality by ${number(constraints.minQuality - effectiveQuality)} points.`);
  } else explanations.push('Meets your minimum quality requirement.');

  if (observedMode)explanations.push(latencyObservation.reason);
  if (empiricalMode)explanations.push(latencyDistribution.reason);
  if (estimatedLatency === null&&!observedMode&&!empiricalMode) explanations.push((assumptions.latencyStatistic||'mean')!=='mean'?'A parametric mean response estimate cannot satisfy a '+assumptions.latencyStatistic.toUpperCase()+' limit. Add an empirical latency distribution at the matching workload.':assumptions.queueScenario?.enabled===true?'Queue extrapolation requires explicitly measured service-only samples; parametric decode speed is not service-time evidence.':'Response latency is unknown: add time to first token and decode speed measured after the first token; total output divided by wall time is not decode speed.');
  else if (estimatedLatency!==null && estimatedLatency > constraints.maxLatency) {
    failedConstraints.push('maxLatency');
    explanations.push(`Exceeds your response limit by ${number(estimatedLatency - constraints.maxLatency)} seconds.`);
  } else if(estimatedLatency!==null) explanations.push(empiricalMode?'The selected '+(latencyDistribution.statistic||'mean')+' estimate meets the response-time limit under the stated measurement/scenario assumptions.':observedMode?'Observed mean meets your response-time limit for the accepted workload scope.':'Meets your estimated response-time limit.');

  if (!context(model.context_window)) explanations.push('Context window is unknown.');
  else if (model.context_window < constraints.requiredContext) {
    failedConstraints.push('requiredContext');
    explanations.push(`Context window is ${number(constraints.requiredContext - model.context_window)} tokens below your requirement.`);
  } else explanations.push('Meets your required context window.');

  if (constraints.requiresOpenWeights) {
    if (model.open_weights === false) {
      failedConstraints.push('requiresOpenWeights');
      explanations.push('Open weights are required, but this model is listed as closed.');
    } else if (model.open_weights === true) explanations.push('Meets your open-weights requirement.');
    else explanations.push('Open-weights status is unknown.');
  } else explanations.push('Open weights are optional for this scenario.');

  return {
    model, monthlyCost, estimatedLatency, costBreakdown:breakdown, latencyMode:empiricalMode?latencyDistribution.mode||'empirical_distribution':observedMode?'observed_workload':'parametric', latencyObservation, effectiveQuality, qualityEvidence, qualityDimension:qualityInfo.dimension,
    ...(empiricalMode?{latencyDistribution}:{}),...(qualityChecks.length?{qualityChecks}:{}),
    ...(evidenceReadiness?{evidenceReadiness}:{}),...(conservative?{pointEstimates,estimateBasis:'confidence_bounds'}:{}),
    qualified: failedConstraints.length === 0 && unknownFields.length === 0,
    failedConstraints, unknownFields, nonRelaxableConstraints, explanations, weightedScore: null,
    relaxations: {
      budget: monthlyCost === null ? null : Math.max(0, monthlyCost - constraints.budget),
      quality: quality(effectiveQuality) && !unknownFields.includes('quality_scale') ? Math.max(0, constraints.minQuality - effectiveQuality) : null,
      latency: estimatedLatency === null ? null : Math.max(0, estimatedLatency - constraints.maxLatency),
      context: context(model.context_window) ? Math.max(0, constraints.requiredContext - model.context_window) : null,
      openWeights: constraints.requiresOpenWeights && model.open_weights === false,
      ...(qualityChecks.length?{qualityDimensions:Object.fromEntries(qualityChecks.map(check=>[check.dimension,check.gap]))}:{})
    }
  };
}

export function runCalculator(models, constraints, workload, weights = DEFAULT_WEIGHTS) {
  const errors = [...validateConstraints(constraints), ...validateWorkload(workload)];
  if (!validateWeights(weights)) errors.push('Ranking weights must be numbers from 0 to 1 and add up to 1.');
  if (!Array.isArray(models)) errors.push('Model data must be a list.');
  else {
    const ids = new Set();
    for (const model of models) {
      if (!ownObject(model) || typeof model.id !== 'string' || !model.id.trim()) {
        errors.push('Every model needs a unique non-empty ID.');
        break;
      }
      if (ids.has(model.id)) { errors.push(`Duplicate model ID: ${model.id}.`); break; }
      ids.add(model.id);
    }
  }
  if (errors.length) return { success: false, errors };
  // Do not rank incompatible benchmark scales against one another without a chosen scale.
  const scoredReal = models.filter(m=>!m.demo && quality(modelQuality(m,constraints).score));
  const scales = new Set(scoredReal.map(m=>modelQuality(m,constraints).evidence.scale || ''));
  const scaleConflict = !constraints.qualityScale && scoredReal.length > 1 && (scales.size > 1 || scales.has(''));
  const effectiveConstraints = scaleConflict ? {...constraints, qualityScale: '__select_a_common_evaluation_scale__'} : constraints;
  const comparability= comparabilityGate(models,effectiveConstraints,modelQuality);
  const evaluatedModels = models.map(model => {
    const row = evaluateModel(model, effectiveConstraints, workload.inputTokens, workload.outputTokens, workload.avgResponseTokens, workload);
    if(comparability.has(model.id)){row.qualified=false;row.failedConstraints.push('Comparability');row.unknownFields.push('quality_protocol');row.nonRelaxableConstraints.push('Comparability');row.explanations.push(...comparability.get(model.id));}
    row.weightedScore = calculateWeightedScore(row, constraints, weights);
    return row;
  });
  const qualifiedModels = evaluatedModels.filter(row => row.qualified);
  // Preserve input order for exact ties, matching the backend decision brief.
  const rankedModels = [...qualifiedModels].sort((a, b) => b.weightedScore - a.weightedScore);
  return {
    success: true, errors: [], scaleConflict, evaluatedModels, qualifiedModels, rankedModels,
    unqualifiedModels: evaluatedModels.filter(row => !row.qualified),
    unknownModels: evaluatedModels.filter(row => row.unknownFields.length),
    paretoFrontier: getParetoFrontier(qualifiedModels)
  };
}

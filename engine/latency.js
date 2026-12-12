/* Empirical response distributions and explicitly assumed queue scenarios.
 * End-to-end observations are never repurposed as service/decode measurements. */
export const LATENCY_PROFILE_LIMITS = Object.freeze({profiles:30,samples:2000});
export const PROFILE_SCOPE_KEYS = Object.freeze(['avgResponseTokens','promptP50Tokens','promptP95Tokens','peakQps','concurrentUsers']);
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const positive=v=>finite(v)&&v>0;
const nonnegative=v=>finite(v)&&v>=0;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=v=>typeof v==='string'&&v.trim().length>0;
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v)&&Number.isFinite(Date.parse(v));

export function profileErrors(profile) {
  const errors=[];
  if(!object(profile))return ['Latency profile must be an object.'];
  if(!text(profile.id)||profile.id.length>200)errors.push('Latency profile needs an ID of at most 200 characters.');
  if(!text(profile.source)||profile.source.length>2000)errors.push('Latency profile needs its measurement source.');
  for(const key of ['method','source_url','model_id','endpoint','reviewed_by','review_id','review_status'])if(profile[key]!=null&&(typeof profile[key]!=='string'||profile[key].length>6000))errors.push('Latency profile '+key+' must be text.');
  if(!validDate(profile.date))errors.push('Latency profile needs a valid measurement date.');
  if(!['end_to_end','service_only'].includes(profile.measurement_kind))errors.push('Measurement kind must be end_to_end or service_only.');
  const scope=profile.workload_scope;
  if(!object(scope)||!PROFILE_SCOPE_KEYS.every(k=>Object.hasOwn(scope,k)))errors.push('Latency profile needs all five explicit workload-scope fields.');
  else {
    if(!Number.isSafeInteger(scope.avgResponseTokens)||scope.avgResponseTokens<1)errors.push('Average response scope must be a positive whole token count.');
    for(const key of ['promptP50Tokens','promptP95Tokens'])if(scope[key]!==null&&(!Number.isSafeInteger(scope[key])||scope[key]<1))errors.push(key+' scope must be a positive whole token count or explicitly null.');
    if(!nonnegative(scope.peakQps))errors.push('Peak QPS scope must be non-negative.');
    if(!Number.isSafeInteger(scope.concurrentUsers)||scope.concurrentUsers<0)errors.push('Concurrency scope must be a non-negative whole number.');
    if(scope.promptP50Tokens!=null&&scope.promptP95Tokens!=null&&scope.promptP50Tokens>scope.promptP95Tokens)errors.push('Prompt scope percentiles must be ordered.');
  }
  if(!object(profile.conditions))errors.push('Measurement conditions must be an object.');
  else {
    for(const key of ['target_qps','actual_qps','concurrency_cap','observed_max_concurrency'])if(profile.conditions[key]!=null&&!nonnegative(profile.conditions[key]))errors.push('Measured '+key+' must be non-negative when supplied.');
    for(const key of ['network_included','queue_excluded'])if(profile.conditions[key]!=null&&typeof profile.conditions[key]!=='boolean')errors.push(key+' must be a boolean when supplied.');
    if(profile.conditions.prompt_sha256!=null&&(typeof profile.conditions.prompt_sha256!=='string'||!/^[a-f0-9]{64}$/.test(profile.conditions.prompt_sha256)))errors.push('Prompt hash must be a lowercase SHA-256 digest when supplied.');
    for(const key of ['prompt_characters','max_output_tokens'])if(profile.conditions[key]!=null&&(!Number.isSafeInteger(profile.conditions[key])||profile.conditions[key]<0))errors.push(key+' must be a non-negative integer when supplied.');
    if(profile.conditions.same_prompt_repeated!=null&&typeof profile.conditions.same_prompt_repeated!=='boolean')errors.push('same_prompt_repeated must be a boolean.');
    for(const key of ['note','sampling_note'])if(profile.conditions[key]!=null&&(typeof profile.conditions[key]!=='string'||profile.conditions[key].length>6000))errors.push(key+' must be text of at most 6000 characters.');
    // A bounded probe's target/cap are its stratum, never proof of sustained capacity.
    if(object(scope)&&profile.conditions.target_qps!=null&&profile.conditions.target_qps!==scope.peakQps)errors.push('Target QPS condition does not match the accepted workload scope.');
    if(object(scope)&&profile.conditions.concurrency_cap!=null&&profile.conditions.concurrency_cap!==scope.concurrentUsers)errors.push('Concurrency cap condition does not match the accepted workload scope.');
  }
  if(!Array.isArray(profile.response_samples)||profile.response_samples.length<1||profile.response_samples.length>LATENCY_PROFILE_LIMITS.samples)errors.push('A latency profile needs 1–2000 actual response samples.');
  else for(const sample of profile.response_samples){
    if(!object(sample)||typeof sample.success!=='boolean'){errors.push('Each response sample needs an explicit success boolean.');break;}
    if(sample.success&&!positive(sample.latency_seconds)){errors.push('Successful response samples need positive finite total durations.');break;}
    if(sample.latency_seconds!=null&&!nonnegative(sample.latency_seconds)){errors.push('Response durations must be finite and non-negative.');break;}
    if(['attempted','truncated'].some(k=>sample[k]!=null&&typeof sample[k]!=='boolean')||sample.success&&sample.attempted===false){errors.push('Sample attempted/truncated must be booleans; a successful response must have been attempted.');break;}
    if(sample.provider_wall_seconds!=null&&!nonnegative(sample.provider_wall_seconds)){errors.push('Provider wall time must be non-negative when supplied.');break;}
    if(sample.error_code!=null&&(typeof sample.error_code!=='string'||sample.error_code.length>200)){errors.push('Sample failure code must be text of at most 200 characters.');break;}
    if(['provider','system_fingerprint'].some(key=>sample[key]!=null&&(typeof sample[key]!=='string'||sample[key].length>300))){errors.push('Observed provider and system fingerprint must be text of at most 300 characters.');break;}
    if(['input_tokens','output_tokens'].some(k=>sample[k]!=null&&(!Number.isSafeInteger(sample[k])||sample[k]<0))){errors.push('Observed sample token counts must be non-negative integers when present.');break;}
  }
  if(profile.intervals!==undefined){
    if(!object(profile.intervals)||Object.keys(profile.intervals).some(k=>!['mean','p50','p95'].includes(k)))errors.push('Latency intervals must be keyed only by mean, p50 or p95.');
    else for(const [statistic,value]of Object.entries(profile.intervals)){
      if(!object(value)||!nonnegative(value.low)||!nonnegative(value.high)||value.high<value.low||!positive(value.confidence)||value.confidence>=1||!text(value.method)||!Number.isSafeInteger(value.n)||value.n<2)errors.push('Each latency interval needs ordered bounds, a confidence level, method and sample count of at least two.');
      else{
        const successful=(Array.isArray(profile.response_samples)?profile.response_samples:[]).filter(x=>x?.success&&positive(x.latency_seconds)).map(x=>x.latency_seconds).sort((a,b)=>a-b);
        const estimate=statistic==='mean'?successful.reduce((a,b)=>a+b/successful.length,0):sampleQuantile(successful,statistic==='p50'?.5:.95);
        if(value.n!==successful.length||!positive(estimate)||value.low>estimate||value.high<estimate)errors.push('Latency interval must match its exact successful sample count and contain the recorded statistic.');
        if(value.seed!=null&&(!Number.isSafeInteger(value.seed)||value.seed<0||value.seed>4294967295))errors.push('Latency interval seed is invalid.');
        if(value.repetitions!=null&&(!Number.isSafeInteger(value.repetitions)||value.repetitions<100||value.repetitions>1000000))errors.push('Latency interval repetition count is invalid.');
      }
    }
  }
  return errors;
}

export function latencyProfilesErrors(profiles) {
  if(!Array.isArray(profiles)||profiles.length<1||profiles.length>LATENCY_PROFILE_LIMITS.profiles)return ['Supply 1–30 empirical latency profiles.'];
  const errors=[],ids=new Set();
  for(const profile of profiles){errors.push(...profileErrors(profile));if(ids.has(profile?.id))errors.push('Latency profile IDs must be unique.');ids.add(profile?.id);}
  return errors;
}

/** Empirical nearest-rank quantile: the observed value at ceil(p*n), no interpolation. */
export function sampleQuantile(sorted,p) {
  if(!Array.isArray(sorted)||!sorted.length||!finite(p)||p<0||p>1)return null;
  return sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
}

export function summarizeLatencyProfile(profile) {
  const errors=profileErrors(profile);
  if(errors.length)return {valid:false,errors,n:0,mean:null,p50:null,p95:null};
  const successful=profile.response_samples.filter(s=>s.success),sorted=successful.map(s=>s.latency_seconds).sort((a,b)=>a-b);
  const records=profile.response_samples.length,notAttempted=profile.response_samples.filter(s=>s.attempted===false).length,attempts=records-notAttempted,failed=attempts-successful.length;
  return {valid:sorted.length>0,errors:sorted.length?[]:['No successful measured responses.'],id:profile.id,n:sorted.length,records,attempts,notAttempted,failed,successRate:attempts?sorted.length/attempts:null,mean:sorted.length?sorted.reduce((sum,v)=>sum+v/sorted.length,0):null,p50:sampleQuantile(sorted,.5),p95:sampleQuantile(sorted,.95),min:sorted[0]??null,max:sorted.at(-1)??null,source:profile.source,date:profile.date,measurementKind:profile.measurement_kind,scope:{...profile.workload_scope},conditions:{...profile.conditions},quantileMethod:'Empirical nearest-rank quantiles of successful observed responses only.',tailSampleWarning:sorted.length<100?'Fewer than 100 successful observations; the observed P95 is supported by fewer than five observations in its upper tail.':null,limitations:['Descriptive sample percentiles are not confidence intervals or a production SLA.','Failed attempts and unattempted records are counted separately; both are excluded from successful-response quantiles.','A probe concurrency cap or target QPS does not establish sustained provider capacity.']};
}

const scopeFor=(outputTokens,w)=>({avgResponseTokens:outputTokens,promptP50Tokens:w.promptP50Tokens??null,promptP95Tokens:w.promptP95Tokens??null,peakQps:w.peakQps??0,concurrentUsers:w.concurrentUsers??0});
const missing=(reason,extras={})=>({valid:false,value:null,reason,summary:null,...extras});

/** Exact, explicitly recorded strata only; no nearest-neighbor or token interpolation. */
export function empiricalLatencyStatus(model,outputTokens,workload={}) {
  if(workload.queueScenario?.enabled===true)return queueLatencyScenario(model,outputTokens,workload);
  const errors=latencyProfilesErrors(model.latency_profiles);
  if(errors.length)return missing(errors.join(' '));
  const scope=scopeFor(outputTokens,workload),statistic=workload.latencyStatistic||'mean';
  if(!['mean','p50','p95'].includes(statistic))return missing('Select a supported latency statistic: mean, p50, or p95.');
  if((workload.additionalNetworkMs??0)!==0||(workload.additionalQueueMs??0)!==0)return missing('Empirical end-to-end response samples already include network and queue effects. Additional network/queue overhead must be zero.');
  const matches=model.latency_profiles.filter(p=>p.measurement_kind==='end_to_end'&&PROFILE_SCOPE_KEYS.every(k=>p.workload_scope[k]===scope[k])&&(!workload.latencyProfileId||p.id===workload.latencyProfileId));
  if(!matches.length)return missing('No end-to-end latency profile exactly matches response length, prompt percentiles, QPS, and concurrency. Run a matching probe or explicitly choose a separate queue scenario; no extrapolation is performed.',{scope,mismatchedFields:PROFILE_SCOPE_KEYS});
  if(matches.length>1)return missing('Several latency profiles match this workload. Select a profile ID to make the evidence choice explicit and reproducible.',{profileIds:matches.map(p=>p.id)});
  const summary=summarizeLatencyProfile(matches[0]);
  if(!summary.valid)return missing(summary.errors.join(' '),{summary});
  return {valid:true,value:summary[statistic],statistic,summary,profileId:matches[0].id,scope,mode:'empirical_distribution',reason:'Observed '+statistic.toUpperCase()+' from '+summary.n+' successful responses at this exact accepted workload/load stratum. '+summary.failed+' failed attempts and '+summary.notAttempted+' unattempted records are excluded from percentiles; this is descriptive evidence, not an SLA.'};
}

export function queueScenarioErrors(scenario) {
  if(!object(scenario))return ['Queue scenario must be an object.'];
  const errors=[];
  if(typeof scenario.enabled!=='boolean')errors.push('Queue scenario enabled must be a boolean.');
  if(!scenario.enabled)return errors;
  if(scenario.accepted!==true)errors.push('Explicitly accept the queue-model assumptions before extrapolation.');
  if(!nonnegative(scenario.arrivalQps))errors.push('Queue arrival rate must be non-negative.');
  if(!Number.isSafeInteger(scenario.servers)||scenario.servers<1||scenario.servers>1000)errors.push('Queue scenario needs 1–1000 identical service slots.');
  if(scenario.additionalNetworkMs!=null&&!nonnegative(scenario.additionalNetworkMs))errors.push('Queue scenario network overhead must be non-negative.');
  if(scenario.profileId!=null&&(!text(scenario.profileId)||scenario.profileId.length>200))errors.push('Queue service profile ID must be non-empty text.');
  return errors;
}

/** M/M/c Erlang-C planning scenario. Assumes Poisson arrivals, independent exponential
 * service, identical parallel slots, infinite queue, no batching/rate caps/timeouts. */
export function queueLatencyScenario(model,outputTokens,workload={}) {
  const scenario=workload.queueScenario,errors=[...queueScenarioErrors(scenario),...latencyProfilesErrors(model.latency_profiles)];
  if(errors.length)return missing(errors.join(' '),{mode:'queue_scenario'});
  if(!scenario.enabled)return missing('Queue scenario is not enabled.',{mode:'queue_scenario'});
  if((workload.latencyStatistic||'mean')!=='mean')return missing('The M/M/c scenario supplies only an assumed mean response time. P50/P95 remain unknown; use an exactly matching empirical load profile for tail statistics.',{mode:'queue_scenario'});
  if((workload.additionalNetworkMs??0)!==0||(workload.additionalQueueMs??0)!==0)return missing('Use only the queue scenario network field; additional workload network/queue offsets would double count overhead.',{mode:'queue_scenario'});
  if((workload.peakQps??0)!==scenario.arrivalQps||(workload.concurrentUsers??0)!==scenario.servers)return missing('Queue arrival QPS and service slots must equal the explicitly selected workload QPS/concurrency assumptions.',{mode:'queue_scenario'});
  const scope=scopeFor(outputTokens,workload),matches=model.latency_profiles.filter(p=>p.measurement_kind==='service_only'&&p.conditions.queue_excluded===true&&p.conditions.network_included===false&&PROFILE_SCOPE_KEYS.slice(0,3).every(k=>p.workload_scope[k]===scope[k])&&(!scenario.profileId||p.id===scenario.profileId));
  if(matches.length!==1)return missing(matches.length?'Select one unambiguous service-only profile.':'Queue extrapolation requires explicitly measured service-only durations with queue excluded and network excluded, at the same response/prompt scope. End-to-end wall times are ineligible.',{mode:'queue_scenario'});
  const summary=summarizeLatencyProfile(matches[0]);
  if(!summary.valid)return missing(summary.errors.join(' '),{mode:'queue_scenario',summary});
  const serviceMean=summary.mean,c=scenario.servers,arrivalQps=scenario.arrivalQps,offeredLoad=arrivalQps*serviceMean,utilization=offeredLoad/c;
  if(utilization>=1)return missing('Assumed offered load equals or exceeds service capacity (utilization ≥ 1). This queue has no finite stationary mean; reduce load or increase verified capacity.',{mode:'queue_scenario',utilization,summary});
  let erlangB=1;for(let k=1;k<=c;k++)erlangB=offeredLoad*erlangB/(k+offeredLoad*erlangB);
  const probabilityWait=erlangB/(1-utilization+utilization*erlangB),queueMean=probabilityWait/(c/serviceMean-arrivalQps),networkMean=(scenario.additionalNetworkMs??0)/1000,value=serviceMean+queueMean+networkMean;
  return {valid:true,value,statistic:'mean',mode:'queue_scenario',profileId:matches[0].id,summary,scope,utilization,probabilityWait,components:{serviceMean,queueMean,networkMean},p50:null,p95:null,assumptions:['User-accepted M/M/c scenario: Poisson arrivals, independent exponential service, identical service slots.','Infinite waiting room; provider rate limits, batching, retries and overload shedding are not modeled.','Service slots are an explicit capacity assumption, not inferred from concurrent users or API quota.','The observed service mean is reused only for an exactly matching response/prompt scope.','Modeled means are planning estimates. No percentile or production SLA is inferred.'],reason:'Explicit M/M/c mean-latency what-if using measured service-only durations. This is extrapolation under accepted queue assumptions, not measured performance at the new load.'};
}

/** Optional deterministic percentile bootstrap. Run in the diagnostic worker, never
 * silently as a confidence band. Assumes IID successful responses within this stratum. */
export function bootstrapLatencyInterval(profile,{statistic='p95',repetitions=500,seed=1729,confidence=.95}={}) {
  const summary=summarizeLatencyProfile(profile);
  if(!summary.valid||summary.n<2)return {available:false,reason:'At least two valid successful response observations are needed.'};
  if(!['mean','p50','p95'].includes(statistic)||!Number.isInteger(repetitions)||repetitions<100||repetitions>2000||!Number.isInteger(seed)||seed<0||seed>4294967295||!finite(confidence)||confidence<=0||confidence>=1)return {available:false,reason:'Invalid resampling settings.'};
  const values=profile.response_samples.filter(s=>s.success).map(s=>s.latency_seconds),draws=[];
  let state=seed>>>0;const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  for(let i=0;i<repetitions;i++){const draw=Array.from({length:values.length},()=>values[Math.floor(random()*values.length)]);draws.push(statistic==='mean'?draw.reduce((sum,v)=>sum+v/draw.length,0):sampleQuantile(draw.sort((a,b)=>a-b),statistic==='p50'?.5:.95));}
  draws.sort((a,b)=>a-b);const alpha=(1-confidence)/2;
  return {available:true,statistic,estimate:summary[statistic],low:sampleQuantile(draws,alpha),high:sampleQuantile(draws,1-alpha),confidence,n:summary.n,repetitions,seed,method:'Percentile bootstrap within one accepted empirical load stratum',limitations:['Assumes IID successful responses; clustered/provider-load-correlated samples violate this assumption.','Does not include failed responses or uncertainty from workload mismatch.','Sparse-tail bootstrap intervals may be unreliable; this is not a future-latency prediction interval or an SLA.']};
}

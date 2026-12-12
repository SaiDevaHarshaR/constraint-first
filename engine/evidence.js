/* Explicit evidence requirements. This checks recorded claims; it does not certify
 * a publisher, authenticate an offline reviewer, or fabricate a confidence band. */
import { empiricalLatencyStatus } from './latency.js';

const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const text=x=>typeof x==='string'&&x.trim().length>0;
const sampleCount=x=>Number.isSafeInteger(x)&&x>0;
const score=x=>finite(x)&&x>=0&&x<=100;
const scopeKeys=['avgResponseTokens','promptP50Tokens','promptP95Tokens','peakQps','concurrentUsers'];
const sections={quality:['minSamples','maxAgeDays','requireInterval','minConfidence','requireEndpoint','requireReview'],latency:['minSamples','maxAgeDays','requireInterval','minConfidence','requireEndpoint','requireLoad','requireReview'],pricing:['maxAgeDays','requireSource']};
const booleanKeys=new Set(['requireInterval','requireEndpoint','requireReview','requireLoad','requireSource']);
export const DEFAULT_EVIDENCE_POLICY=Object.freeze({
  mode:'explore',
  quality:Object.freeze({minSamples:30,maxAgeDays:180,requireInterval:true,minConfidence:.95,requireEndpoint:true,requireReview:false}),
  latency:Object.freeze({minSamples:100,maxAgeDays:30,requireInterval:false,minConfidence:.95,requireEndpoint:true,requireLoad:true,requireReview:false}),
  pricing:Object.freeze({maxAgeDays:7,requireSource:true}),
  useConservativeBounds:false
});

export function evidenceDateMillis(value){
  if(!text(value)||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))return null;
  const [year,month,day]=value.slice(0,10).split('-').map(Number),calendar=new Date(Date.UTC(year,month-1,day));
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day)return null;
  const result=Date.parse(value);return finite(result)?result:null;
}

export function normalizeEvidencePolicy(policy){
  if(!object(policy))return null;
  return {mode:policy.mode??DEFAULT_EVIDENCE_POLICY.mode,asOf:policy.asOf,
    quality:{...DEFAULT_EVIDENCE_POLICY.quality,...(object(policy.quality)?policy.quality:{})},
    latency:{...DEFAULT_EVIDENCE_POLICY.latency,...(object(policy.latency)?policy.latency:{})},
    pricing:{...DEFAULT_EVIDENCE_POLICY.pricing,...(object(policy.pricing)?policy.pricing:{})},
    useConservativeBounds:policy.useConservativeBounds??false};
}

export function validateEvidencePolicy(policy){
  if(!object(policy))return ['Evidence policy must be an object.'];
  const errors=[],p=normalizeEvidencePolicy(policy);
  if(Object.keys(policy).some(k=>!['mode','asOf','quality','latency','pricing','useConservativeBounds'].includes(k)))errors.push('Unsupported evidence-policy field.');
  if(!['explore','strict'].includes(p.mode))errors.push('Evidence mode must be explore or strict.');
  if(evidenceDateMillis(p.asOf)===null)errors.push('Evidence policy needs an explicit ISO review time (asOf); eligibility never reads the current clock.');
  if(typeof p.useConservativeBounds!=='boolean')errors.push('Conservative evidence bounds must be true or false.');
  for(const [section,allowed]of Object.entries(sections)){
    if(policy[section]!==undefined&&!object(policy[section]))errors.push('Evidence '+section+' policy must be an object.');
    if(object(policy[section])&&Object.keys(policy[section]).some(k=>!allowed.includes(k)))errors.push('Unsupported '+section+' evidence-policy field.');
    for(const key of allowed){
      const v=p[section][key];
      if(booleanKeys.has(key)&&typeof v!=='boolean')errors.push(section+'.'+key+' must be true or false.');
      if(key==='minSamples'&&(!Number.isSafeInteger(v)||v<1||v>1000000))errors.push(section+'.minSamples must be 1–1,000,000.');
      if(key==='maxAgeDays'&&(!finite(v)||v<=0||v>3650))errors.push(section+'.maxAgeDays must be positive and at most 3650.');
      if(key==='minConfidence'&&(!finite(v)||v<=0||v>=1))errors.push(section+'.minConfidence must be greater than zero and below one.');
    }
  }
  return errors;
}

function qualityFor(model,dimension){
  if(dimension==='overall')return {score:model.quality_score,evidence:object(model.quality_evidence)?model.quality_evidence:{}};
  const q=object(model.quality_dimensions)&&Object.hasOwn(model.quality_dimensions,dimension)?model.quality_dimensions[dimension]:null;
  return {score:q?.score,evidence:object(q?.evidence)?q.evidence:{}};
}
function endpoint(e){return text(e.model_id)?e.model_id:text(e.endpoint)?e.endpoint:text(e.requested_model)?e.requested_model:null;}
function addReason(reasons,metric,code,detail,action,dimension){reasons.push({code,metric,...(dimension?{dimension}:{}),detail,action});}
function sourcePresent(e){return text(e.source)||text(e.source_url);}
function dateCheck(value,asOf,maxAgeDays,reasons,metric,dimension){
  const ms=evidenceDateMillis(value),now=evidenceDateMillis(asOf);
  if(ms===null){addReason(reasons,metric,'missing_observation_date','The measurement/observation date is missing or invalid. A publication or import date is not its measurement date.','Record the original measurement date or collect a new observation.',dimension);return null;}
  const ageDays=(now-ms)/86400000;
  if(ageDays<0)addReason(reasons,metric,'future_observation','The observation occurs after the frozen review time.','Correct the observation date or explicitly refresh the review time.',dimension);
  else if(ageDays>maxAgeDays)addReason(reasons,metric,'stale_observation',`Evidence is ${Number(ageDays.toFixed(2))} days old; this policy permits ${maxAgeDays}.`,'Collect new evidence or explicitly revise the maximum-age policy.',dimension);
  return ageDays;
}
function interval(low,high,estimate,confidence,method,n,expectedN,max=Infinity){
  const valid=finite(low)&&finite(high)&&low>=0&&high>=low&&high<=max&&finite(estimate)&&low<=estimate&&estimate<=high&&finite(confidence)&&confidence>0&&confidence<1&&text(method)&&sampleCount(n)&&n===expectedN;
  return {valid,low:finite(low)?low:null,high:finite(high)?high:null,confidence:finite(confidence)?confidence:null,method:text(method)?method:null,n:sampleCount(n)?n:null};
}
function reviewCheck(e,required,reasons,metric,dimension){
  const claimed=!!(e.reviewed_by||e.reviewer||e.review_id||e.review_status||e.kind==='reviewed');
  if(required)addReason(reasons,metric,'authenticated_review_required','Offline metadata cannot authenticate an independent review. A local reviewer label or kind is only a supplied claim.','Complete the authenticated decision/service approval workflow; server governance checks its own stored review records.',dimension);
  return {claimed,verified:false};
}

/** Pure and deterministic: all time-dependent checks use the supplied frozen asOf.
 * Requirements apply to the ranking dimension AND each additional hard dimension. */
export function evaluateEvidenceReadiness(model,constraints={},workload={},policy=constraints.evidencePolicy,asOf,computed={}){
  if(!object(model))return {ready:false,level:'unknown',mode:'explore',asOf:asOf??policy?.asOf??null,origin:'supplied_metadata',reasons:[{code:'invalid_model',metric:'identity',detail:'A model card is required.',action:'Select or import an actual model card.'}],metrics:{quality:[],latency:null,pricing:null},conservative:{quality:null,latency:null,dimensions:{}}};
  const input=asOf===undefined?policy:{...policy,asOf},errors=validateEvidencePolicy(input),p=normalizeEvidencePolicy(input);
  if(errors.length)return {ready:false,level:model?.demo?'illustrative':'unknown',mode:p?.mode||'explore',asOf:p?.asOf??null,origin:'supplied_metadata',reasons:errors.map(detail=>({code:'invalid_policy',metric:'policy',detail,action:'Correct the evidence policy before reviewing candidates.'})),metrics:{quality:[],latency:null,pricing:null},conservative:{quality:null,latency:null,dimensions:{}}};
  const reasons=[],metrics={quality:[],latency:null,pricing:null},conservative={quality:null,latency:null,dimensions:{}};
  if(model.demo)addReason(reasons,'identity','fictional_model','This is a fictional arithmetic fixture. Its numbers cannot become real benchmark evidence.','Choose an actual model endpoint and attach real observations.');
  const selected=constraints.qualityDimension||'overall',dimensions=new Map([[selected,constraints.qualityScale||null]]);
  for(const [dimension,requirement]of Object.entries(constraints.qualityMinimums||{}))dimensions.set(dimension,requirement.scale);
  for(const [dimension,expectedScale]of dimensions){
    const start=reasons.length,{score:value,evidence:e}=qualityFor(model,dimension),q=p.quality;
    const fictional=model.demo||['fictional','demo'].includes(e.kind);
    if(!model.demo&&fictional)addReason(reasons,'quality','fictional_evidence','The quality record explicitly identifies fictional/demo evidence. Changing the model label does not make that evidence measured.','Attach a real evaluation result with a traceable source.',dimension);
    if(!score(value))addReason(reasons,'quality','missing_score','No finite 0–100 score is recorded for this dimension.','Evaluate the exact endpoint on a named test set or attach an attributable result.',dimension);
    if(!sourcePresent(e))addReason(reasons,'quality','missing_source','The score has no attributable source.','Attach a source URL or exact dataset/run identifier and author.',dimension);
    if(!text(e.method))addReason(reasons,'quality','missing_method','The scoring and sampling methodology is missing.','Describe the task set, grading rule, sampling and aggregation.',dimension);
    if(!text(e.scale)||expectedScale&&e.scale!==expectedScale)addReason(reasons,'quality','scale_mismatch','The quality scale is absent or differs from the required named scale.','Select comparable evidence on the exact same metric/scale.',dimension);
    const ageDays=dateCheck(e.date,p.asOf,q.maxAgeDays,reasons,'quality',dimension);
    if(!sampleCount(e.n)||e.n<q.minSamples)addReason(reasons,'quality','insufficient_samples',`Recorded sample size ${sampleCount(e.n)?e.n:'unknown'} does not meet the configured minimum ${q.minSamples}. This threshold alone does not establish representativeness.`,'Collect/import a representative set with an actual sample count, or explicitly revise the policy.',dimension);
    const ci=interval(e.ci_low,e.ci_high,value,e.confidence_level??e.confidence,e.ci_method,e.n,e.n,100);
    if((q.requireInterval||p.useConservativeBounds)&&(!ci.valid||ci.confidence<q.minConfidence))addReason(reasons,'quality','missing_valid_interval','A compatible interval with bounds, method, sample count and sufficient confidence level is required.','Compute an appropriate interval from actual case results; do not invent a confidence band.',dimension);
    const declaredEndpoint=endpoint(e);
    if(q.requireEndpoint&&declaredEndpoint!==model.id)addReason(reasons,'quality','endpoint_unmatched','This score does not record the exact requested endpoint ID. A checkpoint name alone does not prove a hosted route matches.','Validate this exact endpoint or record and review an explicit endpoint-specific evaluation.',dimension);
    const review=reviewCheck(e,q.requireReview,reasons,'quality',dimension);
    const measured=sampleCount(e.n)&&evidenceDateMillis(e.date)!==null&&text(e.method)&&sourcePresent(e);
    metrics.quality.push({dimension,score:score(value)?value:null,scale:e.scale||null,source:e.source||e.source_url||null,date:e.date||null,n:sampleCount(e.n)?e.n:null,endpoint:declaredEndpoint,ageDays,interval:ci,review,level:fictional?'illustrative':measured?'measured':sourcePresent(e)?'sourced':'unknown',ready:reasons.length===start,origin:e.source_verified===true?'verification_claim_supplied':'supplied_metadata'});
    const bound=ci.valid&&ci.confidence>=q.minConfidence?ci.low:null;
    conservative.dimensions[dimension]=bound;if(dimension===selected)conservative.quality=bound;
  }

  {
    const start=reasons.length,l=p.latency,statistic=workload.latencyStatistic||'mean';let e={},value=null,n=null,scopeValid=false,declaredEndpoint=null,measurement='unmeasured',successes=[],profile=null;
    if(model.latency_mode==='empirical_distribution'){
      const status=computed.latencyStatus||empiricalLatencyStatus(model,workload.avgResponseTokens,workload);profile=(model.latency_profiles||[]).find(v=>v.id===status.profileId)||null;
      if(status.valid&&status.mode==='empirical_distribution'){
        e=profile||{};value=status.value;n=status.summary.n;scopeValid=true;measurement='empirical_distribution';successes=e.response_samples.filter(v=>v.success);declaredEndpoint=endpoint(e)||e.conditions?.endpoint||null;
        if(!declaredEndpoint&&successes.length&&successes.every(v=>v.requested_model===model.id))declaredEndpoint=model.id;
      }else addReason(reasons,'latency','measurement_scope_missing',status.reason||'No matching empirical response evidence.','Measure the requested response statistic at this exact prompt/response/load scope.');
    }else if(model.latency_mode==='observed_workload'){
      e=model.latency_evidence||{};value=e.mean_response_seconds;n=e.n;declaredEndpoint=endpoint(e);measurement='observed_workload';
      const current={avgResponseTokens:workload.avgResponseTokens,promptP50Tokens:workload.promptP50Tokens??null,promptP95Tokens:workload.promptP95Tokens??null,peakQps:workload.peakQps??0,concurrentUsers:workload.concurrentUsers??0};
      scopeValid=statistic==='mean'&&!workload.queueScenario?.enabled&&!workload.additionalNetworkMs&&!workload.additionalQueueMs&&object(e.workload_scope)&&scopeKeys.every(k=>Object.hasOwn(e.workload_scope,k)&&e.workload_scope[k]===current[k]);
      if(!scopeValid)addReason(reasons,'latency','measurement_scope_missing','The stored mean does not match this exact workload/statistic.','Measure or import the matching workload distribution.');
    }else addReason(reasons,'latency','measured_latency_required','A static TTFT/decode-speed estimate is not a measured end-to-end response distribution.','Run a timing probe or import actual response samples for this workload.');
    if(!sourcePresent(e))addReason(reasons,'latency','missing_source','Latency has no attributable observation source.','Attach the exact measurement run or external observation source.');
    if(!text(e.method))addReason(reasons,'latency','missing_method','Latency sampling and timing methodology is not recorded.','Record how the durations were measured and sampled.');
    const ageDays=dateCheck(e.date,p.asOf,l.maxAgeDays,reasons,'latency');
    if(!sampleCount(n)||n<l.minSamples)addReason(reasons,'latency','insufficient_samples',`Only ${sampleCount(n)?n:'an unknown number of'} successful response samples; policy requires ${l.minSamples}.`,'Collect representative successful and failed attempts; a short probe is not an SLA test.');
    if(l.requireEndpoint&&declaredEndpoint!==model.id)addReason(reasons,'latency','endpoint_unmatched','The exact requested endpoint was not recorded for this profile.','Import or probe the exact selected endpoint with identity metadata.');
    if(successes.some(v=>v.requested_model&&v.requested_model!==model.id))addReason(reasons,'latency','mixed_requested_endpoints','This response profile contains samples requested from a different endpoint.','Separate timing samples by exact requested endpoint.');
    const conditions=object(e.conditions)?e.conditions:{};
    const hasLoad=scopeValid&&object(e.workload_scope)&&e.workload_scope.promptP50Tokens!==null&&e.workload_scope.promptP95Tokens!==null&&e.workload_scope.peakQps>0&&e.workload_scope.concurrentUsers>0&&finite(conditions.actual_qps)&&conditions.actual_qps>0&&finite(conditions.observed_max_concurrency)&&conditions.observed_max_concurrency>0&&conditions.target_qps===e.workload_scope.peakQps&&conditions.concurrency_cap===e.workload_scope.concurrentUsers&&conditions.network_included===true;
    if(l.requireLoad&&!hasLoad)addReason(reasons,'latency','load_conditions_missing','Prompt length, target and actual QPS, concurrency and network inclusion are not all recorded for the matching workload.','Run/import a scoped load observation; target load and a cap alone are not achieved capacity.');
    const supplied=profile?.intervals?.[statistic];
    const ci=profile?interval(supplied?.low,supplied?.high,value,supplied?.confidence,supplied?.method,supplied?.n,n):interval(e.response_ci_low,e.response_ci_high,value,e.confidence_level??e.confidence,e.ci_method,e.n,n);
    if((l.requireInterval||p.useConservativeBounds)&&(!ci.valid||ci.confidence<l.minConfidence))addReason(reasons,'latency','missing_valid_interval','The chosen response statistic lacks a compatible interval with its method, confidence level and exact sample count.','Compute/import an interval for this statistic from the same profile; P90/P99 cannot supply a P95 interval.');
    const review=reviewCheck(e,l.requireReview,reasons,'latency');
    metrics.latency={statistic,estimate:finite(value)?value:null,n:sampleCount(n)?n:null,measurement,scopeValid,loadRecorded:hasLoad,source:e.source||e.source_url||null,date:e.date||null,endpoint:declaredEndpoint,profileId:profile?.id||null,reportedModels:[...new Set(successes.map(s=>s.effective_model).filter(text))].sort(),ageDays,interval:ci,review,ready:reasons.length===start,level:model.demo?'illustrative':scopeValid?'measured':sourcePresent(e)?'sourced':'unknown'};
    conservative.latency=ci.valid&&ci.confidence>=l.minConfidence?ci.high:null;
  }
  {
    const start=reasons.length,source=model.pricing_source_url||model.pricing_evidence?.source_url||model.provider_observation?.source_url||null,date=model.observed_at||model.pricing_evidence?.observed_at||model.provider_observation?.observed_at||null;
    let attributable=false;try{const u=new URL(source);attributable=['https:','http:'].includes(u.protocol);}catch{}
    if(p.pricing.requireSource&&!attributable)addReason(reasons,'pricing','missing_source','Prices have no attributable HTTP(S) source URL.','Refresh provider prices or attach a reviewed pricing source.');
    const ageDays=dateCheck(date,p.asOf,p.pricing.maxAgeDays,reasons,'pricing');
    metrics.pricing={source,date,ageDays,currency:model.pricing_currency||model.currency||'USD',region:model.pricing_region||null,tier:model.pricing_scope||null,ready:reasons.length===start};
  }
  const levels=metrics.quality.map(q=>q.level).concat(metrics.latency.level),level=model.demo||levels.includes('illustrative')?'illustrative':levels.every(v=>v==='measured')?'measured':levels.some(v=>v==='sourced'||v==='measured')?'sourced':'unknown';
  return {ready:reasons.length===0,level,mode:p.mode,asOf:p.asOf,origin:'supplied_metadata',reasons,metrics,conservative,policy:p,limitations:['Completeness of supplied metadata is not independent verification of its truth or endpoint availability.','Configured sample/age/confidence thresholds do not establish representativeness, calibrated accuracy or a production SLA.','Independent approvals and operational governance are checked against authenticated server records, not local reviewer claims.']};
}

import {intervalRanking} from '../engine/score-uncertainty.js';
import {canonicalTariff} from '../engine/tariffs.js';
import {methodErrors,formulaFor} from '../engine/decision-science.js';
/* Versioned, portable decision evidence. Hashes detect changes; they are not signatures. */
import { runCalculator, validateModel, LATENCY_SCOPE_KEYS, COST_DEFAULTS, REALISM_DEFAULTS } from '../engine/index.js';
import { scoreBreakdown } from '../engine/insights.js';
import { normalizeEvidencePolicy, validateEvidencePolicy } from '../engine/evidence.js';

import { verifyDecision as verifyLegacyDecision } from './decision-artifact-v12.js';
import { verifyDecision as verifyV13Decision } from './decision-artifact-v13.js';

export const ARTIFACT_SCHEMA = 'constraint-decision';
export const ENGINE_VERSION = '14.0.0';
export const SCIENCE_ENGINE_VERSION = '15.0.0';
export const TARIFF_ENGINE_VERSION = '16.0.0';
const MAX_BYTES = 6_000_000;
const PRICE_KEYS=['input_price_per_million','output_price_per_million','cached_read_price_per_million','cached_write_price_per_million','batch_input_price_per_million','batch_output_price_per_million','request_price_usd'];
const MODEL_SCALARS=['id','name','provider','demo',...PRICE_KEYS,'quality_score','ttft_ms','output_tokens_per_second','latency_mode','latency_source','context_window','open_weights','pricing_source','pricing_source_url','pricing_override','pricing_override_at','observed_at','source_note','source','model_version','model_card_version','catalog_version','catalog_sha256','catalog_snapshot_id','last_seen','content_sha256','snapshot_sha256','currency','expiration_date','availability','pricing_currency','pricing_region','pricing_service_tier','executable','free_to_run','pricing_scope','pricing_unit','provider_created_at','canonical_slug','provider_record_sha256','lifecycle_status','note','is_router','identity_status','identity_source_url','identity_note'];
const QUALITY_KEYS=['kind','scale','source','source_url','method','date','n','ci_low','ci_high','ci_method','confidence_level','confidence','authored_on','dataset_id','dataset_version','dataset_hash','dataset_sha256','run_id','judge_model','measured_at','grading','passed','total','score_type','split','metric','unit','published_at','checked_at','publisher','checkpoint','endpoint_verified','model_id','endpoint','requested_model','source_verified','reviewed_by','reviewer','review_id','review_status','record_id','source_snapshot_sha256','source_record_sha256','source_revision','catalog_match_kind','catalog_mapping_note','catalog_version_pinned','discovery_only','comparison_required','protocol_version','contamination_notes','benchmark_release_date','measurement_observed_at','prior_alpha','prior_beta','posterior_alpha','posterior_beta','posterior_method','cohort_sha256','posterior_lineage'];
const LATENCY_KEYS=['kind','mean_response_seconds','n','source','source_url','method','date','conditions','throughput_kind','response_ci_low','response_ci_high','ci_method','confidence_level','confidence','concurrency','prompt_tokens','output_tokens','avg_response_tokens','region','endpoint','network','sample_count','run_id','dataset_id','dataset_version','model_id','requested_model','reviewed_by','reviewer','review_id','review_status'];
const COST_KEYS=['ci_low','ci_high','method','confidence_level','source','date','workload_hash','currency'];
const GOVERNANCE_KEYS=['license','data_residency','safety','bias','red_team','red_team_status','reviewed_at','verification','source','source_url','reviewer','status'];
const PROFILE_KEYS=['id','region','currency','usd_per_currency','source_url','observed_at','fx_source','fx_date','method','effective_date','context_tier','min_prompt_tokens','max_prompt_tokens',...PRICE_KEYS];
const RATE_KEYS=['requests_per_minute','tokens_per_minute','requests_per_second','tokens_per_second','concurrency','daily_requests','daily_tokens','rpm','tpm','request_limit','token_limit','prompt_tokens','completion_tokens','max_tokens','source','date','region','endpoint','plan'];
const RAW_PRICE_KEYS=['prompt','completion','request','image','web_search','internal_reasoning','input_cache_read','input_cache_write','audio','audio_input','audio_output','audio_cache','image_output','input_audio_cache','video','discount'];
const CONSTRAINT_KEYS=['budget','minQuality','maxLatency','requiredContext','requiresOpenWeights','qualityScale','qualityDimension'];
const WORKLOAD_KEYS=['inputTokens','outputTokens','avgResponseTokens',...Object.keys(COST_DEFAULTS),...Object.keys(REALISM_DEFAULTS),'latencyStatistic','latencyProfileId'];
const PRIORITY_KEYS=['quality','cost','latency'];
const CATALOG_KEYS=['source','fetched_at','stale','snapshot_sha256','snapshot_id','raw_sha256','count','source_url'];
const finite = x => typeof x === 'number' && Number.isFinite(x);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const scalar=x=>x===null||typeof x==='string'||typeof x==='boolean'||finite(x);
const unsafeKeys=new Set(['__proto__','constructor','prototype']);

function pickScalars(value,keys,label='evidence'){
  if(!object(value))throw Error('Expected an object for '+label+'.');
  const out={};for(const key of keys)if(Object.hasOwn(value,key)&&value[key]!==undefined){if(!scalar(value[key]))throw Error('Invalid scalar '+label+'.'+key+'.');out[key]=value[key];}return out;
}
function optionalRecord(value,keys,label){return value===null?null:pickScalars(value,keys,label);}
function qualityRecord(value,label){
  const clean=optionalRecord(value,QUALITY_KEYS,label);
  if(value?.retrieval!==undefined){
    clean.retrieval=optionalRecord(value.retrieval,['observed_at','content_sha256','origin'],'benchmark retrieval');
    for(const [key,max]of [['observed_at',100],['content_sha256',128],['origin',64]]){const v=clean.retrieval?.[key];if(v!==undefined&&v!==null&&(typeof v!=='string'||v.length>max))throw Error('Invalid benchmark retrieval '+key+'.');}
  }
  return clean;
}
function primitiveList(value,label){if(!Array.isArray(value)||value.length>1000||!value.every(scalar))throw Error('Invalid '+label+' list.');return [...value];}
function profiles(value,label){if(!Array.isArray(value)||value.length>100)throw Error('Invalid '+label+' list.');return value.map(p=>pickScalars(p,PROFILE_KEYS,label));}
function cleanInputs(inputs){
  if(!object(inputs))throw Error('Snapshot inputs are missing.');
  const clean={constraints:pickScalars(inputs.constraints,CONSTRAINT_KEYS,'constraints'),workload:pickScalars(inputs.workload,WORKLOAD_KEYS,'workload'),weights:pickScalars(inputs.weights,PRIORITY_KEYS,'weights')};
  if(inputs.constraints.decisionMethod!==undefined){const errs=methodErrors(inputs.constraints.decisionMethod);if(errs.length)throw Error(errs.join(' '));clean.constraints.decisionMethod=pickScalars(inputs.constraints.decisionMethod,['method','costReference','latencyReference','qualityExponent','requireComparable'],'decision method');}
  if(inputs.constraints.qualityMinimums!==undefined){
    if(!object(inputs.constraints.qualityMinimums)||Object.keys(inputs.constraints.qualityMinimums).length>20)throw Error('Invalid quality minimums.');
    clean.constraints.qualityMinimums={};
    for(const [k,v]of Object.entries(inputs.constraints.qualityMinimums)){if(unsafeKeys.has(k)||!/^[a-zA-Z0-9 _.-]{1,80}$/.test(k))throw Error('Unsupported quality dimension.');clean.constraints.qualityMinimums[k]=pickScalars(v,['min','scale'],'quality minimum');}
  }
  if(inputs.constraints.evidencePolicy!==undefined){
    const errors=validateEvidencePolicy(inputs.constraints.evidencePolicy);if(errors.length)throw Error(errors.join(' '));
    clean.constraints.evidencePolicy=normalizeEvidencePolicy(inputs.constraints.evidencePolicy);
  }
  if(inputs.workload.queueScenario!==undefined)clean.workload.queueScenario=pickScalars(inputs.workload.queueScenario,['enabled','accepted','profileId','arrivalQps','servers','additionalNetworkMs'],'queue scenario');
  clean.priorities=inputs.priorities==null?Object.fromEntries(PRIORITY_KEYS.map(k=>[k,clean.weights[k]*100])):pickScalars(inputs.priorities,PRIORITY_KEYS,'priorities');
  const p=clean.priorities,total=PRIORITY_KEYS.reduce((sum,k)=>sum+(p[k]||0),0);
  if(total<=0||!PRIORITY_KEYS.every(k=>finite(p[k])&&p[k]>=0&&p[k]<=100&&finite(clean.weights[k])&&Math.abs(p[k]/total-clean.weights[k])<=1e-6))throw Error('Stored priorities must normalize to the recorded ranking weights.');
  return clean;
}
function recordedResult(analysis,constraints,weights){
  return {recommended_model_id:analysis.rankedModels[0]?.model.id||null,pareto_model_ids:analysis.paretoFrontier.map(r=>r.model.id).sort(),candidates:analysis.evaluatedModels.map(r=>({id:r.model.id,qualified:r.qualified,failed_constraints:r.failedConstraints,unknown_fields:r.unknownFields,monthly_cost_usd:r.monthlyCost,quality:r.effectiveQuality===undefined?r.model.quality_score:r.effectiveQuality,latency_seconds:r.estimatedLatency,weighted_score:r.weightedScore,score_breakdown:scoreBreakdown(r,constraints,weights),cost_breakdown:r.costBreakdown,...(r.qualityChecks?{quality_checks:r.qualityChecks}:{}),...(r.latencyDistribution?{latency_distribution:r.latencyDistribution}:{}),...(r.evidenceReadiness?{evidence_readiness:r.evidenceReadiness}:{}),...(r.pointEstimates?{point_estimates:r.pointEstimates,estimate_basis:r.estimateBasis}:{})}))};
}

export function canonicalJSON(value) {
  function walk(x, depth=0) {
    if (depth>30) throw Error('Snapshot nesting is too deep.');
    if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number') { if (!finite(x)) throw Error('Snapshot contains a non-finite number.'); return x; }
    if (Array.isArray(x)) return x.map(v=>walk(v,depth+1));
    if (object(x)) { if(Object.getPrototypeOf(x)!==Object.prototype&&Object.getPrototypeOf(x)!==null)throw Error('Snapshot objects must contain plain JSON data.');const clean={}; for(const k of Object.keys(x).sort()) { if(['__proto__','constructor','prototype'].includes(k)) throw Error('Unsupported object key.'); if(x[k] !== undefined) clean[k]=walk(x[k],depth+1); } return clean; }
    throw Error('Unsupported snapshot value.');
  }
  return JSON.stringify(walk(value));
}

export async function sha256(value) {
  if (!globalThis.crypto?.subtle) throw Error('Integrity hashing requires HTTPS or localhost. Open on HTTPS or localhost, then export again.');
  const bytes=new TextEncoder().encode(typeof value==='string'?value:canonicalJSON(value));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

export function snapshotModel(model) {
  const result=pickScalars(model,MODEL_SCALARS,'model');
  if(model.volume_tariff!=null)result.volume_tariff=canonicalTariff(model.volume_tariff);
  if(model.plugin_provenance!==undefined){if(!Array.isArray(model.plugin_provenance)||model.plugin_provenance.length>20)throw Error('Invalid plugin provenance.');result.plugin_provenance=model.plugin_provenance.map(x=>pickScalars(x,['plugin_id','version','kind','issued_at','manifest_sha256','public_key_sha256'],'plugin provenance'));}
  if(model.quality_evidence!==undefined)result.quality_evidence=qualityRecord(model.quality_evidence,'quality evidence');
  for(const [key,allowed]of [['latency_evidence',LATENCY_KEYS],['cost_evidence',COST_KEYS],['governance',GOVERNANCE_KEYS],['rate_limits',RATE_KEYS],['pricing_evidence',PROFILE_KEYS]])if(model[key]!==undefined)result[key]=optionalRecord(model[key],allowed,key);
  if(model.latency_evidence?.workload_scope!==undefined)result.latency_evidence.workload_scope=pickScalars(model.latency_evidence.workload_scope,LATENCY_SCOPE_KEYS,'latency workload scope');
  if(model.latency_measurements!==undefined){
    if(model.latency_measurements===null)result.latency_measurements=null;else{
      const lm=model.latency_measurements,clean=pickScalars(lm,['method','mean_seconds','p50_seconds','p95_seconds','n','mean_input_tokens','mean_output_tokens','min_input_tokens','max_input_tokens','p50_input_tokens','p95_input_tokens','min_output_tokens','max_output_tokens','p50_output_tokens','p95_output_tokens','input_token_samples','output_token_samples','token_definition','scope_note','dataset_sha256','observed_at','date','source','run_id','dataset_id','dataset_version'],'latency measurements');
      if(lm.conditions!==undefined)clean.conditions=optionalRecord(lm.conditions,['network_included','concurrency_cap','transport','measurement_scope','provider','endpoint','repeats','max_tokens','timeout_seconds','ttft_includes_network','ttft_includes_queue','measurement','notes','max_parallel_candidate_requests','temperature','sampling_unit','target_qps','concurrent_end_users','note'],'measurement conditions');
      for(const key of ['samples','response_seconds_samples','input_token_values','output_token_values'])if(lm[key]!==undefined){if(!Array.isArray(lm[key])||lm[key].length>2000||!lm[key].every(v=>finite(v)&&v>=0))throw Error('Latency sample arrays must contain at most 2000 finite non-negative numbers.');clean[key]=[...lm[key]];}
      result.latency_measurements=clean;
    }
  }
  if(model.latency_profiles!==undefined){
    if(!Array.isArray(model.latency_profiles)||model.latency_profiles.length>30)throw Error('Provide at most 30 latency profiles.');
    result.latency_profiles=model.latency_profiles.map(p=>{
      const v=pickScalars(p,['id','source','source_url','date','measurement_kind','run_id','method','model_id','endpoint','reviewed_by','reviewer','review_id','review_status'],'latency profile');
      v.workload_scope=pickScalars(p.workload_scope,LATENCY_SCOPE_KEYS,'latency profile scope');
      v.conditions=pickScalars(p.conditions,['target_qps','actual_qps','concurrency_cap','observed_max_concurrency','network_included','queue_excluded','note','provider','endpoint','prompt_sha256','prompt_characters','max_output_tokens','same_prompt_repeated','sampling_note'],'latency profile conditions');
      if(!Array.isArray(p.response_samples)||p.response_samples.length>2000)throw Error('Provide at most 2000 latency samples per profile.');
      v.response_samples=p.response_samples.map(x=>pickScalars(x,['latency_seconds','input_tokens','output_tokens','success','requested_model','effective_model','started_at','finished_at','concurrency','target_qps','attempted','error_code','truncated','provider_wall_seconds','provider','system_fingerprint'],'latency response sample'));
      if(p.intervals!==undefined){
        if(!object(p.intervals)||Object.keys(p.intervals).some(k=>!['mean','p50','p95'].includes(k)))throw Error('Unsupported latency interval statistic.');
        v.intervals={};for(const [statistic,i]of Object.entries(p.intervals))v.intervals[statistic]=pickScalars(i,['low','high','confidence','method','n','seed','repetitions'],'latency interval');
      }
      return v;
    });
  }
  if(model.provider_observation!==undefined){
    const p=model.provider_observation;
    result.provider_observation=pickScalars(p,['provider_name','tag','quantization','region','data_residency','service_tier','source_url','observed_at','content_sha256','raw_response_sha256','version','uptime','throughput_kind'],'provider observation');
    if(p.performance_provenance!==undefined){
      const provenance=optionalRecord(p.performance_provenance,['observed_at','measured_at','sample_size','applies_to_workload'],'provider performance provenance');
      if(p.performance_provenance?.workload_scope!==undefined)provenance.workload_scope=optionalRecord(p.performance_provenance.workload_scope,LATENCY_SCOPE_KEYS,'provider performance scope');
      result.provider_observation.performance_provenance=provenance;
    }
    for(const key of ['ttft_seconds','throughput_tokens_per_second'])if(p[key]!==undefined)result.provider_observation[key]=pickScalars(p[key],['p50','p75','p90','p95','p99'],'provider percentile');
  }
  if(model.quality_dimensions!==undefined){
    if(model.quality_dimensions!==null&&!object(model.quality_dimensions))throw Error('Quality dimensions must be an object.');
    const dimensions=model.quality_dimensions===null?null:{};
    for(const [dimension,entry]of Object.entries(model.quality_dimensions||{})){
      if(unsafeKeys.has(dimension)||!/^[a-zA-Z0-9 _.-]{1,80}$/.test(dimension))throw Error('Invalid quality dimension name.');
      const item=pickScalars(entry,['score'],'quality dimension');
      if(entry.evidence!==undefined)item.evidence=qualityRecord(entry.evidence,'dimension evidence');
      dimensions[dimension]=item;
    }
    result.quality_dimensions=dimensions;
  }
  for(const key of ['input_modalities','output_modalities'])if(model[key]!==undefined)result[key]=model[key]===null?null:primitiveList(model[key],key);
  for(const key of ['pricing_profiles','pricing_tiers'])if(model[key]!==undefined)result[key]=model[key]===null?null:profiles(model[key],key);
  if(model.catalog_metadata!==undefined){
    if(model.catalog_metadata===null)result.catalog_metadata=null;else{
      const m=model.catalog_metadata,clean=pickScalars(m,['max_completion_tokens','fine_tuning','region','data_residency','license','safety','bias','red_team_status','unknown_note'],'catalog metadata');
      if(m.supported_parameters!==undefined)clean.supported_parameters=m.supported_parameters===null?null:primitiveList(m.supported_parameters,'supported_parameters');
      for(const key of ['rate_limits','per_request_limits'])if(m[key]!==undefined)clean[key]=optionalRecord(m[key],RATE_KEYS,key);
      result.catalog_metadata=clean;
    }
  }
  if(model.raw_pricing!==undefined){
    if(model.raw_pricing===null)result.raw_pricing=null;else{
      const raw=pickScalars(model.raw_pricing,RAW_PRICE_KEYS,'public pricing');
      if(model.raw_pricing.overrides!==undefined){
        if(!Array.isArray(model.raw_pricing.overrides)||model.raw_pricing.overrides.length>1000)throw Error('Invalid conditional pricing overrides.');
        raw.overrides=model.raw_pricing.overrides.map(override=>{const clean=pickScalars(override,[...RAW_PRICE_KEYS,'min_prompt_tokens','utc_start','utc_end'],'pricing override');if(override.utc_days!==undefined)clean.utc_days=primitiveList(override.utc_days,'utc_days');return clean;});
      }
      result.raw_pricing=raw;
    }
  }
  // Explicit nested allowlists omit credential/session/request fields. Freeform evidence text is still user-reviewed.
  return JSON.parse(canonicalJSON(result));
}

export async function createDecision({models,constraints,workload,weights,priorities,catalog={},title='Model selection',service='',notes=''}) {
  if(!Array.isArray(models)||models.length>5000)throw Error('Provide at most 5000 model cards.');
  const cards=models.map(snapshotModel),inputs=cleanInputs({constraints,workload,weights,priorities});
  if(!cards.every(m=>!validateModel(m,{allowUnknown:true}).length))throw Error('Invalid model evidence.');
  const analysis=runCalculator(cards,inputs.constraints,inputs.workload,inputs.weights);
  if(!analysis.success)throw Error(analysis.errors.join(' '));
  const cleanCatalog=pickScalars(catalog||{},CATALOG_KEYS,'catalog');
  const snapshot={schema:ARTIFACT_SCHEMA,schema_version:1,engine_version:cards.some(m=>m.volume_tariff||m.plugin_provenance)?TARIFF_ENGINE_VERSION:inputs.constraints.decisionMethod?SCIENCE_ENGINE_VERSION:ENGINE_VERSION,created_at:new Date().toISOString(),title:String(title).slice(0,160),service:String(service).slice(0,120),notes:String(notes).slice(0,2000),includes_fictional:cards.some(m=>m.demo),inputs,models:cards,catalog:{source:'Unverified or user-supplied',fetched_at:null,stale:null,snapshot_sha256:null,...cleanCatalog},result:recordedResult(analysis,inputs.constraints,inputs.weights)};
  const serialized=canonicalJSON(snapshot);
  if(new TextEncoder().encode(serialized).length>MAX_BYTES)throw Error('Snapshot exceeds 6 MB. Export a smaller reviewed candidate set.');
  // Detached, JSON-normalized bytes are the artifact: no shared references or negative-zero roundtrip difference.
  return {snapshot:JSON.parse(serialized),sha256:await sha256(serialized)};
}

export async function verifyDecision(envelope, {recompute=true}={}) {
  if(!object(envelope)||!object(envelope.snapshot)||typeof envelope.sha256!=='string'||Object.keys(envelope).some(k=>!['snapshot','sha256'].includes(k)))throw Error('Not a decision artifact.');
  const s=envelope.snapshot;
  if(s.schema!==ARTIFACT_SCHEMA||s.schema_version!==1)throw Error('Unsupported decision schema.');
  if(s.engine_version==='12.0.0')return verifyLegacyDecision(envelope,{recompute});
  if(s.engine_version==='13.0.0')return verifyV13Decision(envelope,{recompute});
  if(![ENGINE_VERSION,SCIENCE_ENGINE_VERSION,TARIFF_ENGINE_VERSION].includes(s.engine_version))throw Error('This decision requires engine '+String(s.engine_version)+'. Keep its recorded results; use the matching release to reproduce it.');
  if(s.engine_version!==TARIFF_ENGINE_VERSION&&(s.engine_version===SCIENCE_ENGINE_VERSION)!==!!s.inputs?.constraints?.decisionMethod)throw Error('Decision method and engine version do not match.');
  if((s.engine_version===TARIFF_ENGINE_VERSION)!==!!s.models?.some?.(m=>m.volume_tariff||m.plugin_provenance))throw Error('Tariff evidence and engine version do not match.');
  if(Object.keys(s).some(k=>!['schema','schema_version','engine_version','created_at','title','service','notes','includes_fictional','inputs','models','catalog','result'].includes(k)))throw Error('Unsupported snapshot fields.');
  if(!Array.isArray(s.models)||s.models.length>5000||!s.models.every(m=>!validateModel(m,{allowUnknown:true}).length))throw Error('Invalid model evidence.');
  if(!object(s.inputs)||!object(s.result))throw Error('Snapshot has no inputs or results.');
  const serialized=canonicalJSON(s); if(new TextEncoder().encode(serialized).length>MAX_BYTES)throw Error('Snapshot exceeds 6 MB.');
  if(!/^[a-f0-9]{64}$/.test(envelope.sha256)||await sha256(serialized)!==envelope.sha256)throw Error('Integrity check failed. This snapshot was changed.');
  const models=s.models.map(snapshotModel),inputs=cleanInputs(s.inputs),catalog=pickScalars(s.catalog,CATALOG_KEYS,'catalog');
  if(canonicalJSON(models)!==canonicalJSON(s.models)||canonicalJSON(inputs)!==canonicalJSON(s.inputs)||canonicalJSON(catalog)!==canonicalJSON(s.catalog))throw Error('Snapshot contains unsupported evidence or input fields.');
  if(s.includes_fictional!==models.some(m=>m.demo))throw Error('Fictional-data label differs from the locked evidence.');
  if(typeof s.created_at!=='string'||!Number.isFinite(Date.parse(s.created_at))||typeof s.title!=='string'||typeof s.service!=='string'||typeof s.notes!=='string')throw Error('Invalid decision metadata.');
  const a=runCalculator(models,inputs.constraints,inputs.workload,inputs.weights);
  if(!a.success)throw Error(a.errors.join(' '));
  if(recompute&&canonicalJSON(recordedResult(a,inputs.constraints,inputs.weights))!==canonicalJSON(s.result))throw Error('Recorded candidate results do not reproduce exactly with this engine.');
  return {snapshot:JSON.parse(serialized),analysis:a,sha256:envelope.sha256};
}

function base64url(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function decode64(s){if(!/^[a-zA-Z0-9_-]+$/.test(s))throw Error('Invalid shared link.');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
async function boundedRead(stream){const reader=stream.getReader(),chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();throw Error('Shared snapshot is too large.');}chunks.push(value);}}finally{reader.releaseLock();}const all=new Uint8Array(size);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.length;}return all;}

export async function encodeDecision(envelope){
  const verified=await verifyDecision(envelope);
  const bytes=new TextEncoder().encode(canonicalJSON({snapshot:verified.snapshot,sha256:verified.sha256}));if(bytes.length>MAX_BYTES)throw Error('Decision is too large to share.');
  const zipped=typeof CompressionStream!=='undefined';
  const data=zipped?await boundedRead(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))):bytes;
  const value='v1.'+(zipped?'gz.':'raw.')+base64url(data);
  if(value.length>24000)throw Error('This complete snapshot is too large for a reliable URL. Download Decision JSON and send that file instead.');
  return value;
}
export async function decodeDecision(value){
  if(typeof value!=='string'||value.length>24000)throw Error('Shared link is too large.');
  const [version,codec,encoded,...extra]=value.split('.');if(version!=='v1'||!['gz','raw'].includes(codec)||extra.length)throw Error('Unsupported shared link format.');
  const bytes=decode64(encoded||'');
  if(codec==='gz'&&typeof DecompressionStream==='undefined')throw Error('This browser cannot open compressed links. Import the Decision JSON file instead.');
  const data=codec==='gz'?await boundedRead(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))):bytes;
  const envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));const verified=await verifyDecision(envelope);return {snapshot:verified.snapshot,sha256:verified.sha256};
}

export function decisionMarkdown({snapshot:s,sha256:hash}) {
  const n=x=>finite(x)?x.toLocaleString('en-US',{maximumFractionDigits:6}):'Unknown';
  const text=x=>String(x??'Not supplied').replace(/[\r\n]/g,' ').replace(/\|/g,'\\|');
  const out=['# '+text(s.title),'',`Service: ${text(s.service||'Not specified')}`,`Created: ${s.created_at}`,`Schema: ${s.schema} v${s.schema_version} · engine ${s.engine_version}`,`SHA-256: ${hash}`,'','This hash detects changed content. It is not a digital signature or an approval.',s.includes_fictional?'**FICTIONAL PRACTICE DATA — not a real model recommendation.**':'Scores and rates are supplied evidence; source claims have not been independently audited.','', '## Decision',`Recommended model ID: ${s.result.recommended_model_id||'None meets all hard limits with complete evidence.'}`,`Pareto model IDs: ${s.result.pareto_model_ids.join(', ')||'None'}`,s.notes?'Rationale: '+text(s.notes):'','## Locked inputs','```json',JSON.stringify(s.inputs,null,2),'```','','## Formula','Only candidates satisfying every hard constraint and evidence requirement are ranked.',formulaFor(s.inputs.constraints.decisionMethod),'Candidate-pool min/max normalization is not used. A weight change cannot rescue a filtered candidate.','','## Candidates',`Ranking objective: ${text(s.inputs.constraints.qualityDimension||'overall')} · ${text(s.inputs.constraints.qualityScale||'unspecified scale')}. Native benchmark values are not generic task-accuracy percentages.`,'| Model ID | Cost USD/month | Named metric value | Response s | Weighted score / 100 | Fit |','|---|---:|---:|---:|---:|---|'];
  for(const r of s.result.candidates)out.push(`| ${text(r.id)} | ${n(r.monthly_cost_usd)} | ${n(r.quality)} | ${n(r.latency_seconds)} | ${n(r.weighted_score===null?null:r.weighted_score*100)} | ${r.qualified?'Meets limits':text([...r.failed_constraints,...r.unknown_fields].join('; '))} |`);
  out.push('','## Evidence and score components');
  for(const r of s.result.candidates){const m=s.models.find(m=>m.id===r.id);out.push('',`### ${text(m.name)} (${text(m.id)})`,'```json',JSON.stringify({model:m,score:r.score_breakdown,cost:r.cost_breakdown,...(r.quality_checks?{quality_checks:r.quality_checks}:{}),...(r.latency_distribution?{latency_distribution:r.latency_distribution}:{}),...(r.evidence_readiness?{evidence_readiness:r.evidence_readiness}:{}),...(r.point_estimates?{point_estimates:r.point_estimates,estimate_basis:r.estimate_basis}:{})},null,2),'```');}
  const modelsById=new Map(s.models.map(m=>[m.id,m]));
  const uncertainty=intervalRanking(s.result.candidates.map(r=>{const model=modelsById.get(r.id),dim=s.inputs.constraints.qualityDimension||'overall',e=dim==='overall'?model.quality_evidence:model.quality_dimensions?.[dim]?.evidence;return {model,qualityEvidence:e,effectiveQuality:r.quality,estimatedLatency:r.latency_seconds,monthlyCost:r.monthly_cost_usd,qualified:r.qualified,unknownFields:r.unknown_fields,evidenceReadiness:r.evidence_readiness,pointEstimates:r.point_estimates};}),s.inputs.constraints,s.inputs.weights);
  out.push('','## Supplied metric intervals and conditional ranking bounds',uncertainty.note,'| Model ID | Original scale / metric | Quality interval | Latency interval (s) | Conditional score / 100 | Limit crossing |','|---|---|---|---|---|---|');
  for(const x of uncertainty.records){const model=modelsById.get(x.id),dim=s.inputs.constraints.qualityDimension||'overall',e=dim==='overall'?model.quality_evidence:model.quality_dimensions?.[dim]?.evidence;out.push(`| ${text(x.id)} | ${text(e?.scale)} / ${text(e?.metric||e?.grading)} | ${x.axes.quality?n(x.axes.quality.low)+'–'+n(x.axes.quality.high)+' ('+n(x.axes.quality.level*100)+'%, n='+x.axes.quality.n+')':'Unknown'} | ${x.axes.latency?n(x.axes.latency.low)+'–'+n(x.axes.latency.high):'Unknown'} | ${x.lower===null?'Not available':n(x.lower*100)+'–'+n(x.upper*100)} | ${text(x.crosses.join(', ')||'None shown')} |`);}
  out.push('','## Reproduction','Open the accompanying Decision JSON or locked URL in the indicated engine version. It includes all candidate evidence, not just the winning model. Live price refresh is suspended while the snapshot is locked.','Changes to providers after this timestamp do not alter this artifact.','Confidence bounds apply only where supplied with a method; they are not invented. Static latency and modeled cost are not an SLA or billing guarantee.','');return out.join('\n');
}

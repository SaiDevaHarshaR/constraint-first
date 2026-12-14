/* Named, versioned evidence cohorts. No fuzzy joins or cross-protocol score mixing. */
import {comparableKey,DEFAULT_METHOD} from './decision-science.js';
import {modelQuality,validateModel,calculateCost} from './index.js';
import {discoveryUtility} from './discovery-readiness.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const safeDimension=x=>typeof x==='string'&&/^[A-Za-z0-9 _.-]{1,80}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
export const PUBLIC_SOURCES=Object.freeze([
 ['livebench','LiveBench historical category scores','data/livebench-evidence.json'],
 ['aider','Aider coding configurations','data/aider-evidence.json'],
 ['publisher','Qwen published comparison tables','data/publisher-cohort.json']
]);
export function buildCohorts(payloads,targets=[]){
 const eligible=targets.filter(m=>m&&typeof m.id==='string'&&!m.demo&&!m.is_router&&!m.id.startsWith('~')&&!['openrouter/free','openrouter/auto'].includes(m.id));const ids=new Set(eligible.map(m=>m.id)),groups=new Map(),canonical=new Map();
 for(const m of eligible){if(typeof m.canonical_slug==='string'&&m.canonical_slug&&!m.canonical_slug.startsWith('~')){if(!canonical.has(m.canonical_slug))canonical.set(m.canonical_slug,new Set());canonical.get(m.canonical_slug).add(m.id);}}
 for(const payload of payloads){for(const original of payload?.records||[]){
  let record=original;if(record?.match_kind==='provider_permaslug_association'&&Array.isArray(record.catalog_ids)){const aliases=record.catalog_ids.flatMap(id=>[...(canonical.get(id)||[])]);const joined=[...new Set([...record.catalog_ids,...aliases])];if(joined.length>record.catalog_ids.length)record={...record,catalog_ids:joined,mapping_note:(record.mapping_note||'')+' Also matched exact canonical_slug supplied by the catalog; serving variant and endpoint equivalence unverified.'};}
  const q=record?.quality,e=q?.evidence;
  if(!q||!finite(q.score)||q.score<0||q.score>100||!safeDimension(q.dimension)||!Array.isArray(record.catalog_ids)||!record.catalog_ids.length||typeof record.id!=='string')continue;
  const key=comparableKey(e,q.dimension);if(!key)continue;
  let g=groups.get(key);if(!g){g={key,dimension:q.dimension,scale:e.scale,source:payload.source?.label||e.source,items:[],matched:new Set(),options:new Map()};groups.set(key,g);}
  const item={record,snapshot:payload.snapshot||{}};g.items.push(item);
  for(const id of record.catalog_ids){if(typeof id!=='string')continue;if(ids.has(id))g.matched.add(id);if(!g.options.has(id))g.options.set(id,[]);g.options.get(id).push(item);}
 }}
 return [...groups.values()].map(g=>({...g,matchedCount:g.matched.size,uniqueCount:[...g.matched].filter(id=>g.options.get(id).length===1).length})).sort((a,b)=>b.uniqueCount-a.uniqueCount||b.matchedCount-a.matchedCount||a.scale.localeCompare(b.scale)||a.key.localeCompare(b.key));
}
export function bestCohort(groups,constraints){
 // If the engineer already chose a scale, prefer that exact dimension and scale.
 // Otherwise maximize coverage, never the benchmark score.
 const matching=groups.filter(g=>g.dimension===constraints?.qualityDimension&&g.scale===constraints?.qualityScale&&g.uniqueCount>0);
 return matching[0]||groups.find(g=>g.uniqueCount>0)||groups[0]||null;
}
export function attachRecord(model,item){
 const r=item?.record,q=r?.quality,e=q?.evidence,s=item?.snapshot||{};
 if(!model||model.demo||model.is_router||!r?.catalog_ids?.includes(model.id)||!safeDimension(q?.dimension)||!comparableKey(e,q.dimension)||!finite(q.score)||q.score<0||q.score>100)throw Error('No exact, comparable public evidence association.');
 // Provenance metadata cannot assert verified route/workload equivalence.
 const evidence={...JSON.parse(JSON.stringify(e)),kind:'public_benchmark',comparison_required:true,source_verified:false,endpoint_verified:false,record_id:r.id,checkpoint:r.checkpoint,catalog_match_kind:r.match_kind||'reviewed association',catalog_mapping_note:r.mapping_note||'Checkpoint association; not endpoint verification.',catalog_version_pinned:r.version_pinned===true,...(r.match_kind==='provider_permaslug_association'||r.match_kind==='analyst_reviewed_association'?{discovery_only:true}:{}),retrieval:{observed_at:s.observed_at||null,content_sha256:s.content_sha256||null,origin:s.origin||'unknown'}};
 const next={...model,quality_dimensions:{...(model.quality_dimensions||{}),[q.dimension]:{score:q.score,evidence}}};
 if(q.dimension==='overall'){next.quality_score=q.score;next.quality_evidence=evidence;}
 if(validateModel(next,{allowUnknown:true}).length)throw Error('Invalid resulting model card.');return next;
}
export function planCohort(group,targets,workspace=[],workload={}){
 if(!group)return {rows:[],updates:[],matched:0};const existing=new Map(workspace.map(m=>[m.id,m])),rows=[],updates=[];
 for(const target of targets){if(!target||target.demo||target.is_router||['openrouter/free','openrouter/auto'].includes(target.id))continue;
  const model=existing.get(target.id)||target,options=group.options.get(model.id)||[],current=modelQuality(model,{qualityDimension:group.dimension});
  let status='No exact match',item=null,next=null;
  if(options.length>1)status='Multiple configurations — select manually';
  else if(options.length===1){item=options[0];const same=current.evidence?.record_id===item.record.id&&current.evidence?.scale===group.scale&&current.score===item.record.quality.score&&current.evidence?.source_record_sha256===item.record.quality.evidence.source_record_sha256;
   if(same)status='Already attached';
   else if(finite(current.score))status='Existing evidence preserved';
   else {try{next=attachRecord(model,item);status='Ready to attach';updates.push(next);}catch{status='Invalid record — excluded';}}
  }
  const displayed=next||model;rows.push({id:model.id,model:displayed,status,item,options,existingScore:current.score,score:item?.record.quality.score??null,cost:calculateCost(displayed,workload.inputTokens,workload.outputTokens,workload),attached:status==='Ready to attach'||status==='Already attached'});
 }
 return {rows,updates,matched:rows.filter(r=>r.item).length};
}
export function cohortConstraints(c,group){return {...c,qualityDimension:group.dimension,qualityScale:group.scale,decisionMethod:{...(c.decisionMethod||DEFAULT_METHOD),requireComparable:true,method:c.decisionMethod?.method==='linear'?'fixed_utility':c.decisionMethod?.method||'fixed_utility'}};}

/** Distinct catalog IDs, not record count. Report ambiguous and usable matches separately. */
export function evidenceCoverage(payloads,targets){
 const ids=new Set(targets.filter(m=>m&&!m.demo&&!m.is_router&&!m.id.startsWith('~')&&!['openrouter/free','openrouter/auto'].includes(m.id)).map(m=>m.id));
 const groups=buildCohorts(payloads,targets),matched=new Set(),unique=new Set(),feed=new Set(),historical=new Set();
 for(const g of groups){for(const id of g.matched){matched.add(id);const options=g.options.get(id)||[];if(options.length===1)unique.add(id);for(const {record} of options){if(record.match_kind==='provider_permaslug_association')feed.add(id);else historical.add(id);}}}
 return {total:ids.size,matched:matched.size,unambiguous:unique.size,ambiguousOnly:[...matched].filter(id=>!unique.has(id)).length,feed:feed.size,historical:historical.size,missing:ids.size-matched.size,groups:groups.length};
}

/** Cost/quality discovery ONLY. Latency is deliberately excluded from this separate
 * comparison; this never alters qualification, Pareto, or the formal recommendation. */
export function discoveryShortlist(plan,c,{limit=6}={}){
 const rows=(plan?.rows||[]).filter(r=>r.item&&r.attached&&finite(r.cost)&&finite(r.score));
 const records=rows.map(r=>{
  const m=r.model,q=r.score;const failed=[];if(r.cost>c.budget)failed.push('budget');if(q<c.minQuality)failed.push('selected metric minimum');if(!finite(m.context_window))failed.push('context unknown');else if(m.context_window<c.requiredContext)failed.push('context');if(c.requiresOpenWeights&&m.open_weights!==true)failed.push('open weights');
  const expires=m.expiration_date?Date.parse(m.expiration_date):NaN;if(Number.isFinite(expires)&&expires<=Date.now())failed.push('expired listing');
  // Fixed equal weights on observed cost and named metric; no renormalization of production weights.
  const discoveryScore=discoveryUtility(q,r.cost,c);
  return {...r,failed,discoveryScore};
 });
 return records.sort((a,b)=>a.failed.length-b.failed.length||b.discoveryScore-a.discoveryScore||a.id.localeCompare(b.id)).slice(0,limit);
}

/** Prefer a comparable published cohort with at least two usable, interval-bearing
 * historical matches when no metric has been chosen; otherwise use coverage.
 * Never choose a cohort because its scores happen to be high. */
export function starterCohort(groups,targets,workspace,workload,c){
 if(c.qualityScale)return groups.find(g=>g.dimension===c.qualityDimension&&g.scale===c.qualityScale&&g.uniqueCount>0)||null;
 const reviewed=groups.map(g=>({g,rows:planCohort(g,targets.filter(m=>g.matched.has(m.id)),workspace,workload).rows.filter(r=>r.attached&&finite(r.cost))}));
 const bounded=reviewed.filter(({rows})=>rows.filter(r=>{const e=r.item?.record.quality.evidence;return r.item?.record.match_kind!=='provider_permaslug_association'&&finite(e?.ci_low)&&finite(e?.ci_high)&&Number.isSafeInteger(e?.n)&&e.n>0&&finite(e?.confidence_level)&&!!e?.ci_method;}).length>=2);
 return (bounded.find(x=>x.rows.length>=2)||reviewed.find(x=>x.rows.length>=2)||reviewed.find(x=>x.rows.length>0))?.g||bestCohort(groups,c);
}

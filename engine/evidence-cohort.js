/* Named, versioned evidence cohorts. No fuzzy joins or cross-protocol score mixing. */
import {comparableKey,DEFAULT_METHOD} from './decision-science.js';
import {modelQuality,validateModel,calculateCost} from './index.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const safeDimension=x=>typeof x==='string'&&/^[A-Za-z0-9 _.-]{1,80}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
export const PUBLIC_SOURCES=Object.freeze([
 ['livebench','LiveBench historical category scores','data/livebench-evidence.json'],
 ['aider','Aider coding configurations','data/aider-evidence.json'],
 ['publisher','Qwen published comparison tables','data/publisher-cohort.json']
]);
export function buildCohorts(payloads,targets=[]){
 const ids=new Set(targets.filter(m=>m&&!m.demo&&!m.is_router).map(m=>m.id)),groups=new Map();
 for(const payload of payloads){for(const record of payload?.records||[]){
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
 const evidence={...JSON.parse(JSON.stringify(e)),kind:'public_benchmark',source_verified:false,endpoint_verified:false,record_id:r.id,checkpoint:r.checkpoint,catalog_match_kind:r.match_kind||'reviewed association',catalog_mapping_note:r.mapping_note||'Checkpoint association; not endpoint verification.',catalog_version_pinned:r.version_pinned===true,retrieval:{observed_at:s.observed_at||null,content_sha256:s.content_sha256||null,origin:s.origin||'unknown'}};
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
  const displayed=next||model;rows.push({id:model.id,model:displayed,status,item,existingScore:current.score,score:item?.record.quality.score??null,cost:calculateCost(displayed,workload.inputTokens,workload.outputTokens,workload),attached:status==='Ready to attach'||status==='Already attached'});
 }
 return {rows,updates,matched:rows.filter(r=>r.item).length};
}
export function cohortConstraints(c,group){return {...c,qualityDimension:group.dimension,qualityScale:group.scale,decisionMethod:{...(c.decisionMethod||DEFAULT_METHOD),requireComparable:true,method:c.decisionMethod?.method==='linear'?'fixed_utility':c.decisionMethod?.method||'fixed_utility'}};}

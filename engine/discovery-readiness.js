/* Discovery is a separate, explicitly provisional cost/metric comparison.
 * It never changes the calculator's hard-limit eligibility or Pareto frontier. */
import {scoreInterval} from './score-uncertainty.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const nonDataFailures=new Set(['Evidence','Comparability']);
export function discoveryUtility(quality,cost,c){
 if(!finite(quality)||quality<0||quality>100||!finite(cost)||cost<0)return null;
 const ref=c.decisionMethod?.costReference;
 return .5*Math.sqrt(quality/100)+.5*Math.pow(2,-cost/(finite(ref)&&ref>0?ref:100));
}
export function candidateReadiness(row,c){
 const e=row.qualityEvidence||{},q=row.pointEstimates?.quality??row.effectiveQuality;
 const comparable=!row.unknownFields?.includes('quality_scale')&&!row.unknownFields?.includes('quality_protocol')&&(!c.qualityScale||e.scale===c.qualityScale);
 const published=!row.model.demo&&e.kind==='public_benchmark'&&comparable&&!!e.scale&&finite(q);
 const known=(row.failedConstraints||[]).filter(x=>!nonDataFailures.has(x)&&!(published&&e.endpoint_verified!==true&&x==='minQuality'));
 const reportedGap=published&&q<c.minQuality;
 const status=row.qualified?'qualified':known.length?'outside':reportedGap?'reported_gap':'pending';
 const score=published?discoveryUtility(q,row.monthlyCost,c):null;
 const qi=published?scoreInterval(row,c,{quality:.4,cost:.3,latency:.3}).axes.quality:null;
 const interval=qi&&finite(score)?{low:discoveryUtility(qi.low,row.monthlyCost,c),high:discoveryUtility(qi.high,row.monthlyCost,c),metric:qi}:null;
 return {row,status,known,reportedGap,published,score,interval,comparable};
}
export function discoveryAssessment(rows,c){
 const states=rows.map(r=>candidateReadiness(r,c));
 const provisional=states.filter(r=>r.published&&!r.row.qualified);
 const order={pending:0,reported_gap:1,outside:2,qualified:3};
 const ranked=provisional.filter(r=>finite(r.score)).sort((a,b)=>order[a.status]-order[b.status]||b.score-a.score||a.row.model.id.localeCompare(b.row.model.id));
 return {qualified:states.filter(r=>r.status==='qualified').length,pending:states.filter(r=>r.status==='pending').length,reportedGap:states.filter(r=>r.status==='reported_gap').length,outside:states.filter(r=>r.status==='outside').length,provisional:ranked,publicCount:provisional.length};
}
export function discoveryIdentity(groups){
 const identities=new Map();
 for(const g of groups)for(const id of g.matched){
  const entries=g.options.get(id)||[];
  for(const {record} of entries){
   const old=identities.get(id),historical=record.match_kind!=='provider_permaslug_association';
   const name=record.display_name||record.checkpoint||id;
   if(!old||historical&&!old.historical)identities.set(id,{name,checkpoint:record.checkpoint,source:record.quality.evidence.source,historical,checkpoints:new Set([record.checkpoint||name])});else if(old.historical===historical)old.checkpoints.add(record.checkpoint||name);
  }
 }
 return identities;
}

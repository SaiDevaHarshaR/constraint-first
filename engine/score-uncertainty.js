/* Monotone score bounds on the supplied metric ranges. No probability of success. */
import {utilities,scoreUtilities} from './decision-science.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const range=(lo,hi,v)=>finite(lo)&&finite(hi)&&finite(v)&&lo>=0&&lo<=v&&v<=hi;
export function scoreInterval(row,c,w){
 const q=row.pointEstimates?row.pointEstimates.quality:row.effectiveQuality===undefined?row.model?.quality_score:row.effectiveQuality;
 const latency=row.pointEstimates?row.pointEstimates.latency:row.estimatedLatency, cost=row.monthlyCost, e=row.qualityEvidence||row.model?.quality_evidence||{};
 const qi=!row.model?.demo&&(!c.qualityScale||e.scale===c.qualityScale)&&!row.unknownFields?.includes('quality_scale')&&!row.unknownFields?.includes('quality_protocol')&&range(e.ci_low,e.ci_high,q)&&e.ci_high<=100&&finite(e.confidence_level)&&e.confidence_level>0&&e.confidence_level<1&&Number.isSafeInteger(e.n)&&e.n>0&&typeof e.ci_method==='string'&&e.ci_method.trim()?{low:e.ci_low,high:e.ci_high,method:e.ci_method,level:e.confidence_level,n:e.n}:null;
 const l=row.evidenceReadiness?.metrics?.latency,li=!row.model?.demo&&l?.scopeValid&&l.interval?.valid&&range(l.interval.low,l.interval.high,latency)?l.interval:null;
 const axes={quality:qi,latency:li,cost:null},crosses=[];
 if(qi&&qi.low<c.minQuality&&qi.high>=c.minQuality)crosses.push('quality');
 if(li&&li.low<=c.maxLatency&&li.high>c.maxLatency)crosses.push('latency');
 let lower=null,upper=null;
 if(row.qualified&&finite(q)&&finite(latency)&&finite(cost)&&(qi||li)){
  const at=(quality,seconds)=>scoreUtilities(utilities({...row,effectiveQuality:quality,estimatedLatency:seconds},c),w,c.decisionMethod?.method||'linear');
  // Bounds conditional on remaining values and on staying inside hard limits.
  lower=at(Math.max(qi?.low??q,c.minQuality),Math.min(li?.high??latency,c.maxLatency));
  upper=at(qi?.high??q,li?.low??latency);
  if(!finite(lower)||!finite(upper)){lower=null;upper=null;}
 }
 return {id:row.model.id,axes,lower,upper,crosses,eligible:row.qualified,conditional:true,note:'Score range varies only applicable supplied intervals; other values are fixed. Not a joint confidence interval or a probability of passing. Hard limits still apply.'};
}
export function intervalRanking(rows,c,w){
 const records=rows.map(r=>scoreInterval(r,c,w));
 // Compare bounds only for fully ranked rows; missing intervals are not certainty.
 const ranked=records.filter(r=>r.eligible&&finite(r.lower)&&finite(r.upper));
 const maxLow=ranked.length?Math.max(...ranked.map(r=>r.lower)):null;
 const possible=ranked.filter(r=>r.upper>=maxLow-1e-12).map(r=>r.id);
 return {records,possibleLeadersAmongBounded:possible,missingIntervalCount:records.filter(r=>r.eligible&&r.lower===null).length,note:'Conditional interval overlap among eligible candidates with supplied intervals. Missing intervals and correlations prevent a definitive robust ranking.'};
}

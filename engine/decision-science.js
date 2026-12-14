/* Versioned, deterministic MCDM. Hard eligibility is supplied by the calculator.
 * Utilities are fixed independently of the candidate pool and hard limits.
 * Weight perturbation is a declared scenario distribution, not predictive confidence. */
export const SCIENCE_VERSION='constraint-science/1.0.0';
const keys=['quality','cost','latency'];
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const text=x=>typeof x==='string'&&!!x.trim();
export const DEFAULT_METHOD=Object.freeze({method:'fixed_utility',costReference:100,latencyReference:5,qualityExponent:.5,requireComparable:true});
export function methodErrors(m){
 if(m===undefined)return [];
 if(!m||typeof m!=='object'||Array.isArray(m))return ['Decision method must be an object.'];
 const e=[];
 if(Object.keys(m).some(k=>!Object.hasOwn(DEFAULT_METHOD,k)))e.push('Unsupported decision-method field.');
 if(!['linear','fixed_utility','weighted_product','ideal_distance'].includes(m.method))e.push('Unknown decision method.');
 for(const k of ['costReference','latencyReference','qualityExponent'])if(!finite(m[k])||m[k]<=0||m[k]>1e9)e.push(k+' must be positive and at most 1e9.');
 if(finite(m.qualityExponent)&&m.qualityExponent>5)e.push('Quality exponent must be at most 5.');
 if(typeof m.requireComparable!=='boolean')e.push('Comparability gate must be a boolean.');
 return e;
}
export function comparableKey(e,dimension){
 if(!e||!text(e.scale)||!text(e.method)||!text(e.source_url||e.source)||!text(dimension))return null;
 // A name alone cannot identify a task set. Hash/revision/version must be shared.
 const dataset=e.dataset_id||e.dataset_hash||e.dataset_sha256;
 const revision=e.dataset_sha256||e.dataset_hash||e.dataset_version||e.source_revision;
 const protocol=e.grading||e.metric||e.score_type;
 if(!text(dataset)||revision==null||!String(revision).trim()||!text(protocol))return null;
 return JSON.stringify([dimension,e.scale,dataset,String(revision),e.dataset_version??null,protocol,e.metric||null,e.protocol_version||null,e.judge_model||null]);
}
export function comparabilityGate(models,c,getQuality){
 const result=new Map();
 if(!c.decisionMethod?.requireComparable&&!models.some(m=>!m.demo&&[c.qualityDimension||'overall',...Object.keys(c.qualityMinimums||{})].some(d=>getQuality(m,{qualityDimension:d}).evidence?.comparison_required===true)))return result;
 const dimensions=new Map([[c.qualityDimension||'overall',c.qualityScale||'']]);
 for(const [dim,req] of Object.entries(c.qualityMinimums||{}))dimensions.set(dim,req.scale);
 for(const [dimension,scale] of dimensions){
  const records=models.filter(m=>!m.demo).map(m=>({m,q:getQuality(m,{qualityDimension:dimension})}));
  const usable=records.filter(x=>finite(x.q.score)&&!!scale&&x.q.evidence?.scale===scale&&comparableKey(x.q.evidence,dimension));
  const groups=new Set(usable.map(x=>comparableKey(x.q.evidence,dimension)));
  for(const {m,q} of records){
   const valid=finite(q.score)&&!!scale&&q.evidence?.scale===scale&&!!comparableKey(q.evidence,dimension)&&groups.size===1;
   if(!valid){if(!result.has(m.id))result.set(m.id,[]);result.get(m.id).push(dimension+': '+(!scale?'Choose an explicit common scale.':groups.size>1?'Multiple dataset/protocol identities on this scale. Select one versioned protocol.':'Missing matching versioned dataset, protocol or source.'));}
  }
 }
 return result;
}
const qrow=r=>r.effectiveQuality===undefined?r.model?.quality_score:r.effectiveQuality;
export function utilities(row,c,method=c.decisionMethod){
 const q=qrow(row),cost=row.monthlyCost,lat=row.estimatedLatency;
 if(!method||method.method==='linear')return {quality:finite(q)?q/100:null,cost:finite(cost)&&c.budget>0?1-cost/c.budget:null,latency:finite(lat)&&c.maxLatency>0?1-lat/c.maxLatency:null};
 return {quality:finite(q)?Math.pow(q/100,method.qualityExponent):null,cost:finite(cost)?Math.pow(2,-cost/method.costReference):null,latency:finite(lat)?Math.pow(2,-lat/method.latencyReference):null};
}
export function scoreUtilities(u,weights,method='linear'){
 if(keys.some(k=>!finite(u[k])||!finite(weights[k])))return null;
 if(method==='weighted_product')return keys.reduce((p,k)=>weights[k]===0?p:p*Math.pow(u[k],weights[k]),1);
 if(method==='ideal_distance'){
  const a=Math.sqrt(keys.reduce((s,k)=>s+weights[k]*(1-u[k])**2,0)),b=Math.sqrt(keys.reduce((s,k)=>s+weights[k]*u[k]**2,0));
  return a+b===0?null:b/(a+b);
 }
 return keys.reduce((s,k)=>s+u[k]*weights[k],0);
}
export function scienceScore(row,c,weights){return row.qualified?scoreUtilities(utilities(row,c),weights,c.decisionMethod?.method):null;}
export function formulaFor(method){
 if(!method||method.method==='linear')return '100 × [w_quality × (quality / 100) + w_cost × (1 − monthly_cost / budget) + w_latency × (1 − response_seconds / response_limit)]';
 const u='uQ=(Q/100)^'+method.qualityExponent+'; uC=2^(−cost/'+method.costReference+'); uL=2^(−latency/'+method.latencyReference+'). ';
 return u+({fixed_utility:'Score = 100 × Σ(wᵢuᵢ)',weighted_product:'Score = 100 × Π(uᵢ^wᵢ) (zero-weight axes omitted)',ideal_distance:'Score = 100 × d−/(d+ + d−); weighted Euclidean distances to fixed ideals (1,1,1) and (0,0,0)'}[method.method]);
}
function rng(seed){let a=seed>>>0;return ()=>{a=(Math.imul(1664525,a)+1013904223)>>>0;return (a+.5)/4294967296;};}
/** Finite, reproducible weight scenarios. Not a probability of production success.
 * Use the stated utility functions and common feasible cohort; no invented metric distributions. */
export function robustness(rows,c,w,{trials=256,seed=1729,spread=.35}={}){
 if(!Number.isInteger(trials)||trials<1||trials>2048||!Number.isInteger(seed)||!finite(spread)||spread<0||spread>1)throw Error('Invalid weight scenario settings.');
 const pool=rows.filter(r=>r.qualified).map(r=>({id:r.model.id,u:utilities(r,c)}));
 if(!pool.length)return {available:false,reason:'No feasible comparable candidates.'};
 const method=c.decisionMethod?.method||'linear',r=rng(seed),base=pool.map(p=>({id:p.id,score:scoreUtilities(p.u,w,method)})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 const count=new Map(pool.map(p=>[p.id,{id:p.id,wins:0,regretSum:0,worstRegret:0,minScore:1}]));
 for(let i=0;i<trials;i++){
  // Convex perturbation towards random simplex weights (uniform Dirichlet(1,1,1)).
  const d=keys.map(()=>-Math.log(r())),sum=d.reduce((a,b)=>a+b,0),weights=Object.fromEntries(keys.map((k,j)=>[k,(1-spread)*w[k]+spread*d[j]/sum]));
  const scored=pool.map(p=>({id:p.id,score:scoreUtilities(p.u,weights,method)})),best=Math.max(...scored.map(s=>s.score)),ties=scored.filter(s=>Math.abs(best-s.score)<1e-12).length;
  for(const s of scored){const x=count.get(s.id),regret=best-s.score;if(regret<1e-12)x.wins+=1/ties;x.regretSum+=regret;x.worstRegret=Math.max(x.worstRegret,regret);x.minScore=Math.min(x.minScore,s.score);}
 }
 const results=[...count.values()].map(x=>({id:x.id,winShare:x.wins/trials,meanRegret:x.regretSum/trials,worstRegret:x.worstRegret,minScore:x.minScore})).sort((a,b)=>a.worstRegret-b.worstRegret||b.winShare-a.winShare||a.id.localeCompare(b.id));
 return {available:true,version:SCIENCE_VERSION,trials,seed,spread,baseWinner:base[0].id,minimaxRegret:results[0].id,results,note:'Randomized weight scenarios conditional on fixed observed/assumed metrics; no probability of task success. Worst regret is over these finite scenarios, not a proof over all uncertainties.'};
}
export function qualityBreakEven(winner,challenger,c,w){
 if(!winner?.qualified||!challenger?.qualified)return null;
 const current=qrow(winner),minimum=c.minQuality,method=c.decisionMethod?.method||'linear',target=scienceScore(challenger,c,w);
 if(!finite(current)||!finite(target))return null;
 const at=q=>scoreUtilities(utilities({...winner,effectiveQuality:q},c),w,method);
 if(at(minimum)>target+1e-10)return {drop:null,note:'No ranking flip before the hard minimum; a lower quality would fail eligibility.'};
 if(at(current)<=target+1e-10)return {drop:0,threshold:current,note:'Already tied or below challenger.'};
 let low=minimum,high=current;for(let i=0;i<60;i++){const mid=(low+high)/2;if(at(mid)>target)high=mid;else low=mid;}
 return {drop:current-low,threshold:low,note:'One-factor score crossing, other metrics and hard limits fixed.'};
}

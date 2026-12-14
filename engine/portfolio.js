/* Bounded exhaustive two-model allocation planning. No provider calls or routed
 * quality predictions. Routing-class labels must be validated on real tasks. */
import {comparabilityGate} from './decision-science.js';
import {modelQuality,evaluateModel,costBreakdown,validateConstraints,validateWorkload,REALISM_DEFAULTS} from './index.js';

export const PORTFOLIO_LIMITS=Object.freeze({candidates:40,classes:2,maxGridIntervals:20,alternatives:10});
const fixedKeys=['monthlyEvalCost','monthlyInfraCost','monthlyComplianceCost','monthlyOpsCost','fineTuneCost'];
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=x=>typeof x==='string'&&x.trim().length>0;
const EPS=1e-10;
const zeroFixed=w=>({...w,...Object.fromEntries(fixedKeys.map(k=>[k,0]))});
const lexical=(a,b)=>a<b?-1:a>b?1:0;
const compare=(a,b)=>a.monthlyCost-b.monthlyCost||(a.expectedSerialLatency??Number.MAX_VALUE)-(b.expectedSerialLatency??Number.MAX_VALUE)||lexical(a.key,b.key);
const responseMean=row=>row.estimateBasis==='confidence_bounds'&&row.latencyDistribution?.statistic==='mean'?row.estimatedLatency:row.latencyMode==='empirical_distribution'?row.latencyDistribution?.summary?.mean??null:row.estimatedLatency;

function validateOptions(options){
  const errors=[];
  if(!object(options))return ['Supply the routing-class assumptions.'];
  if(!Array.isArray(options.classes)||options.classes.length!==2)errors.push('Define exactly two workload classes.');
  else {
    const ids=new Set();let sum=0;
    for(const c of options.classes){
      if(!object(c)||!text(c.id)||c.id.length>100||ids.has(c.id)){errors.push('Workload classes need distinct IDs.');continue;}
      ids.add(c.id);
      if(!finite(c.share)||c.share<=0||c.share>=1)errors.push('Each workload class must have a share strictly between zero and one.');else sum+=c.share;
      if(!finite(c.minQuality)||c.minQuality<0||c.minQuality>100)errors.push('Each class needs a 0–100 quality minimum.');
      if(!text(c.qualityScale)||c.qualityScale.length>120)errors.push('Each class needs an explicit common quality evidence scale.');
      if(c.qualityDimension!=null&&(typeof c.qualityDimension!=='string'||!/^[a-zA-Z0-9 _.-]{1,80}$/.test(c.qualityDimension)))errors.push('Class quality dimension must be a simple name.');
    }
    if(Math.abs(sum-1)>1e-8)errors.push('Workload-class shares must add to one.');
  }
  const rate=options.fallbackRate??0,step=options.gridStep??.1,intervals=Math.round(1/step);
  if(!finite(rate)||rate<0||rate>1)errors.push('Fallback rate must be between zero and one.');
  if(!finite(step)||step<.05||step>1||Math.abs(intervals*step-1)>1e-8||intervals>PORTFOLIO_LIMITS.maxGridIntervals)errors.push('Allocation grid step must divide one exactly and be between .05 and 1.');
  if(options.candidateIds!=null&&(!Array.isArray(options.candidateIds)||!options.candidateIds.every(text)||new Set(options.candidateIds).size!==options.candidateIds.length))errors.push('Candidate IDs must be a list of distinct model IDs.');
  return errors;
}

/** Select the least-cost feasible pair across every grid allocation for the explicit
 * shortlist. Classes override only the single-model ranking quality bar; all other
 * hard limits, including simultaneous dimension minima, remain in force. */
export function optimizePortfolio(models,constraints,workload,options={}) {
  const errors=[...validateConstraints(constraints),...validateWorkload(workload),...validateOptions(options)];
  if((options?.fallbackRate??0)>0&&(workload?.latencyStatistic||'mean')!=='mean')errors.push('Serial fallback planning requires a mean latency statistic. Endpoint P50/P95 values cannot be added to produce a routed percentile.');
  if(!Array.isArray(models)||!models.every(m=>object(m)&&text(m.id))||new Set((models||[]).map(m=>m?.id)).size!==(models||[]).length)errors.push('Portfolio models need unique IDs.');
  if(errors.length)return {success:false,errors,recommendation:null,alternatives:[],gaps:[]};
  const requested=options.candidateIds?new Set(options.candidateIds):null;
  const pool=requested?models.filter(m=>requested.has(m.id)):models;
  if(requested&&pool.length!==requested.size)return {success:false,errors:['At least one selected portfolio candidate is missing from the model snapshot.'],recommendation:null,alternatives:[],gaps:[]};
  if(pool.length<2||pool.length>PORTFOLIO_LIMITS.candidates)return {success:false,errors:['Choose 2–40 explicit portfolio candidates. No catalog candidates are silently discarded.'],recommendation:null,alternatives:[],gaps:[],search:{availableCandidates:models.length,selectedCandidates:pool.length,limit:PORTFOLIO_LIMITS.candidates}};
  const classes=options.classes.map(c=>({...c,qualityDimension:c.qualityDimension||constraints.qualityDimension||'overall'}));
  const fallbackRate=options.fallbackRate??0,step=options.gridStep??.1,intervals=Math.round(1/step),w={...REALISM_DEFAULTS,...workload},usageWorkload=zeroFixed(w);
  const fixed=Object.entries(w).filter(([k])=>fixedKeys.includes(k)&&k!=='fineTuneCost').reduce((sum,[,v])=>sum+v,0)+w.fineTuneCost/w.amortizationMonths;
  // Per-model full-volume marginal costs are linear under reviewed fixed rate profiles.
  // Pre-compute once; no rounding traffic proportions into artificial free requests.
  const classGates=classes.map(c=>comparabilityGate(pool,{...constraints,qualityDimension:c.qualityDimension,qualityScale:c.qualityScale},modelQuality));
  const prepared=pool.map(model=>({model,usage:costBreakdown(model,usageWorkload).total,checks:classes.map((c,i)=>{const row=evaluateModel(model,{...constraints,budget:Number.MAX_VALUE,minQuality:c.minQuality,qualityDimension:c.qualityDimension,qualityScale:c.qualityScale},w.inputTokens,w.outputTokens,w.avgResponseTokens,usageWorkload);if(classGates[i].has(model.id)){row.qualified=false;row.failedConstraints.push('Comparability');row.unknownFields.push('quality_protocol');}return row;})}));
  const gaps=classes.map((c,index)=>({kind:'class_eligibility',classId:c.id,requiredQuality:c.minQuality,qualityDimension:c.qualityDimension,qualityScale:c.qualityScale,eligibleIds:prepared.filter(p=>p.checks[index].qualified).map(p=>p.model.id),ineligible:prepared.filter(p=>!p.checks[index].qualified).map(p=>({id:p.model.id,failedConstraints:p.checks[index].failedConstraints,missingEvidence:p.checks[index].unknownFields,qualityChecks:p.checks[index].qualityChecks||[]}))}));
  const assumptions=['Optimization minimizes expected monthly USD over the stated two-class allocation grid and explicit candidate shortlist.','Class shares are assumed to describe the same fractions of monthly requests and input/output token volume; class-specific token mixes require separate scenarios.','A class-specific quality bar replaces the single-model ranking quality bar only for that class. Simultaneous dimension minima, context, open weights, availability, and response limit remain hard constraints.','Per-class model quality is checked on its named evidence scale. No mixed/routed quality score is fabricated; router classification accuracy is unknown until evaluated.','A→B fallback probability is user supplied. Each failed A attempt is fully billed, B uses the same token mix, and fallback is serial.','Static or scoped response statistics are reused at their recorded load; routing shares do not establish new provider throughput or capacity.','Fixed evaluation, infrastructure, compliance, operations, and amortized fine-tuning costs are counted once.','This plans an allocation; it does not switch live traffic or prove a production SLA.'];
  let feasibleCount=0,evaluatedAllocations=0,pairs=0,bestOverBudget=null,serialRejected=0;
  const best=[];
  const retain=row=>{feasibleCount++;best.push(row);best.sort(compare);if(best.length>PORTFOLIO_LIMITS.alternatives+1)best.pop();};
  const build=(a,b,ratios)=>{
    const primaryShare=classes.reduce((sum,c,k)=>sum+c.share*ratios[k],0),secondaryShare=1-primaryShare;
    if(primaryShare<=EPS||(secondaryShare<=EPS&&fallbackRate===0))return null;
    const primaryCost=a.usage*primaryShare,secondaryCost=b.usage*secondaryShare,fallbackCost=b.usage*primaryShare*fallbackRate;
    const monthlyCost=primaryCost+secondaryCost+fallbackCost+fixed;
    const allocations=classes.map((c,k)=>{const la=responseMean(a.checks[k]),lb=responseMean(b.checks[k]),x=ratios[k];return {classId:c.id,classShare:c.share,qualityDimension:c.qualityDimension,qualityScale:c.qualityScale,minQuality:c.minQuality,primaryShare:x,secondaryShare:1-x,primaryQuality:x>0?a.checks[k].effectiveQuality:null,secondaryQuality:(x<1||fallbackRate>0&&x>0)?b.checks[k].effectiveQuality:null,latencyStatistic:w.latencyStatistic||'mean',primaryLatency:x>0?a.checks[k].estimatedLatency:null,secondaryLatency:x<1||fallbackRate>0?b.checks[k].estimatedLatency:null,expectedLatency:x===0?lb:x===1&&fallbackRate===0?la:finite(la)&&finite(lb)?x*la+(1-x)*lb+x*fallbackRate*lb:null,fallbackPathLatency:x>0&&fallbackRate>0?la+lb:null};});
    const expectedSerialLatency=allocations.reduce((sum,c)=>sum+c.classShare*c.expectedLatency,0),worstFallbackPathLatency=Math.max(0,...allocations.map(c=>c.fallbackPathLatency||0));
    return {key:a.model.id+'|'+b.model.id+'|'+ratios.join(','),primaryId:a.model.id,secondaryId:b.model.id,primaryShare,secondaryShare,fallbackRate,monthlyCost,components:{primary:primaryCost,secondary:secondaryCost,fallback:fallbackCost,fixed},expectedSerialLatency,worstFallbackPathLatency:worstFallbackPathLatency||null,quality:null,allocations};
  };
  for(let ai=0;ai<prepared.length;ai++)for(let bi=0;bi<prepared.length;bi++){
    if(ai===bi||fallbackRate===0&&bi<ai)continue;
    const a=prepared[ai],b=prepared[bi];if(!finite(a.usage)||!finite(b.usage))continue;pairs++;
    const choices=classes.map((c,k)=>{
      const ca=a.checks[k],cb=b.checks[k],eligibleA=ca.qualified,eligibleB=cb.qualified;
      const canFallback=fallbackRate===0||eligibleB&&ca.estimatedLatency+cb.estimatedLatency<=constraints.maxLatency;
      if(eligibleA&&fallbackRate>0&&!canFallback)serialRejected++;
      if(!eligibleA||!canFallback)return eligibleB?[0]:[];
      if(!eligibleB)return [1];
      return Array.from({length:intervals+1},(_,i)=>i/intervals);
    });
    for(const x of choices[0])for(const y of choices[1]){
      evaluatedAllocations++;const result=build(a,b,[x,y]);if(!result)continue;
      if(result.monthlyCost<=constraints.budget)retain(result);
      else if(!bestOverBudget||compare(result,bestOverBudget)<0)bestOverBudget=result;
    }
  }
  const singles=prepared.filter(p=>p.checks.every(r=>r.qualified)&&finite(p.usage)).map(p=>({id:p.model.id,monthlyCost:p.usage+fixed,withinBudget:p.usage+fixed<=constraints.budget,quality:null,classQualities:classes.map((c,k)=>({classId:c.id,score:p.checks[k].effectiveQuality,scale:c.qualityScale,dimension:c.qualityDimension})),expectedLatency:p.checks.reduce((sum,r,k)=>sum+classes[k].share*responseMean(r),0)})).sort((a,b)=>a.monthlyCost-b.monthlyCost||a.expectedLatency-b.expectedLatency||lexical(a.id,b.id));
  if(!best.length&&bestOverBudget)gaps.push({kind:'budget',current:constraints.budget,required:bestOverBudget.monthlyCost,delta:bestOverBudget.monthlyCost-constraints.budget,allocation:bestOverBudget});
  if(!best.length&&serialRejected)gaps.push({kind:'serial_fallback_latency',message:'At least one otherwise eligible A→B fallback path exceeds the response limit. Reducing the assumed failure rate above zero does not remove a serial-path violation.',rejectedClassPairs:serialRejected});
  if(!best.length&&!bestOverBudget)gaps.push({kind:'no_feasible_pair',message:'No two used endpoints satisfy the class/evidence/response requirements on this grid. Review the class eligibility details or compare the single-model baseline.'});
  const recommendation=best[0]||null;
  return {success:true,feasible:!!recommendation,recommendation,alternatives:best.slice(1),singleModelBaseline:singles[0]||null,singleModelAlternatives:singles.slice(1,5),gaps,classes,assumptions,search:{candidateIds:pool.map(m=>m.id),availableCandidates:models.length,selectedCandidates:pool.length,pairs,gridStep:step,evaluatedAllocations,feasibleAllocations:feasibleCount,objective:'Minimum expected monthly cost, then expected serial response time, then stable IDs/allocation',scope:'Exhaustive two-model grid search over the explicit shortlist; not a continuous allocation or catalog-wide global optimum.'},comparison:recommendation&&singles[0]?{savingsAgainstSingle:singles[0].monthlyCost-recommendation.monthlyCost,note:singles[0].monthlyCost<recommendation.monthlyCost?'The single-model baseline is cheaper. Two-model operation adds complexity and needs an operational reason.':'The portfolio is cheaper under the stated class mix; validate routing accuracy and fallback behavior before adopting it.'}:null};
}

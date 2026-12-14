/* Pure worker job runner, also usable by tests and environments without Workers. */
import {DEFAULT_WEIGHTS} from './index.js';
import {createCalculator,weightSensitivity,objectiveAblation,uncertaintyReport,kneePoint,constraintGapAnalysis} from './insights.js';
import {optimizePortfolio} from './portfolio.js';
import {robustness} from './decision-science.js';
import {bootstrapLatencyInterval} from './latency.js';
const now=()=>globalThis.performance?.now?.()??Date.now();

export function createEngineRunner(){
  const calculate=createCalculator();
  return payload=>{
    const start=now(),{models,constraints,workload,weights=DEFAULT_WEIGHTS}=payload;
    const analysis=calculate(models,constraints,workload,weights),engineDone=now();
    let diagnostics=null,portfolio=null,latencyInterval=null;
    if(analysis.success&&payload.diagnostics){
      const compact=scenario=>payload.fullDiagnostics?scenario:{...scenario,eligibleCount:scenario.order.length,totalRanked:scenario.order.length,truncated:scenario.order.length>20,order:scenario.order.slice(0,20),scores:scenario.scores.slice(0,20)};
      diagnostics={sensitivity:Object.fromEntries(['quality','cost','latency'].map(key=>[key,weightSensitivity(analysis.evaluatedModels,constraints,weights,key).map(compact)])),ablation:objectiveAblation(analysis.evaluatedModels,constraints,weights).map(compact),uncertainty:uncertaintyReport(analysis.evaluatedModels,constraints),knee:kneePoint(analysis.paretoFrontier),gaps:constraintGapAnalysis(analysis,constraints)};
    }
    const diagnosticsDone=now();
    if(analysis.success&&payload.portfolio)portfolio=optimizePortfolio(models,constraints,workload,payload.portfolio);
    const portfolioDone=now();
    if(analysis.success&&payload.latencyInterval){
      const request=payload.latencyInterval,model=models.find(m=>m.id===request.modelId),profile=model?.latency_profiles?.find(p=>p.id===request.profileId);
      latencyInterval=bootstrapLatencyInterval(profile,request);
    }
    const scienceReport=analysis.success&&payload.science?robustness(analysis.evaluatedModels,constraints,weights,payload.science):null;
    const finished=now();
    return {analysis,diagnostics,portfolio,latencyInterval,scienceReport,timing:{engineMs:engineDone-start,diagnosticsMs:diagnosticsDone-engineDone,portfolioMs:portfolioDone-diagnosticsDone,resamplingMs:finished-portfolioDone,computeMs:finished-start}};
  };
}

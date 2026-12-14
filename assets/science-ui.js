import {element as el,action,input,select,details,table,format} from './ui-kit.js';
import {DEFAULT_METHOD,formulaFor,qualityBreakEven} from '../engine/decision-science.js';
import {EngineClient} from '../engine/client.js';
import {createDecision} from './decision-artifact.js';
export function mountScienceUI({getState,download}){
 const form=document.getElementById('calculator-form');
 const {root,body}=details('Decision method & robustness',{id:'science-method-panel'});
 const mode=select('Scoring method','science-method',[['legacy','Explore · legacy score'],['fixed_utility','Research · fixed utility'],['weighted_product','Research · weighted product'],['ideal_distance','Research · fixed-ideal distance'],['linear','Research · linear headroom']]);
 const cost=input('Cost reference · USD/month','science-cost-ref',{type:'number',value:100,min:0.01,step:'any'}),lat=input('Latency reference · seconds','science-lat-ref',{type:'number',value:5,min:0.001,step:'any'}),power=input('Quality utility exponent','science-quality-power',{type:'number',value:0.5,min:0.01,max:5,step:'any'});
 const summary=root.querySelector('summary');const formula=el('p',undefined,'field-hint'),status=el('p',undefined,'lab-status'),result=el('div');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const spread=input('Weight perturbation (%)','science-spread',{type:'number',value:35,min:0,max:100,step:1});
 const trials=select('Weight scenarios','science-trials',[['128','128'],['256','256'],['512','512'],['1024','1024']]);trials.control.value='256';
 const engine=new EngineClient({allowMainThreadFallback:false});let pending=0,lastReport=null,lastAnalysis=undefined;
 const run=action('Stress-test eligible rankings',calculate,'button primary compact'),save=action('Export reproducible stress test',()=>{if(lastReport)download('constraint-weight-stress.json',JSON.stringify(lastReport,null,2),'application/json');});save.disabled=true;
 const reference=el('div',undefined,'science-reference-fields');reference.append(cost.wrap,lat.wrap,power.wrap);
 body.append(el('p','Hard limits apply first. Research methods require one versioned dataset and grading protocol per quality dimension. Public results still need applicable timing and price evidence. Explore is illustrative.','field-hint'),mode.wrap,reference,formula,el('p','Weight exploration keeps metrics fixed. These simulated win frequencies are not probabilities of production success.','field-hint'),spread.wrap,trials.wrap,run,save,status,result);
 form.append(root);
 function readMethod(){if(mode.control.value==='legacy')return undefined;return {...DEFAULT_METHOD,method:mode.control.value,costReference:cost.control.value===''?null:Number(cost.control.value),latencyReference:lat.control.value===''?null:Number(lat.control.value),qualityExponent:power.control.value===''?null:Number(power.control.value)};}
 function writeMethod(m){mode.control.value=m?.method||'legacy';cost.control.value=m?.costReference??100;lat.control.value=m?.latencyReference??5;power.control.value=m?.qualityExponent??.5;}
 function render(){const s=getState(),m=s.constraints?.decisionMethod;summary.textContent='Decision method · '+(m?'Research / comparable protocols':'Explore / illustrative')+' · robustness';reference.hidden=!m||m.method==='linear';formula.textContent=formulaFor(m);if(s.analysis!==lastAnalysis){lastAnalysis=s.analysis;++pending;engine.cancel();lastReport=null;save.disabled=true;result.replaceChildren();status.textContent='';}run.disabled=!s.analysis?.success||!s.analysis.rankedModels.length||s.sharedLocked;}
 async function calculate(){const s=getState();if(!s.analysis?.success||s.sharedLocked)return;const original=s.analysis,ticket=++pending;lastReport=null;save.disabled=true;run.disabled=true;result.replaceChildren();status.textContent='Computing weight scenarios in a background worker…';try{
 const options={trials:Number(trials.control.value),spread:Number(spread.control.value)/100,seed:1729};
 const job=await engine.analyze({models:s.models,constraints:s.constraints,workload:s.workload,weights:s.weights,science:options});
 if(ticket!==pending||original!==getState().analysis)return;
 const report=job.scienceReport;if(!report?.available){status.textContent=report?.reason||'No feasible cohort.';return;}
 const names=new Map(s.models.map(m=>[m.id,m.name]));const rows=report.results.slice(0,15);const best=job.analysis.rankedModels;
 result.append(el('p','Minimax observed regret: '+(names.get(report.minimaxRegret)||report.minimaxRegret),'operation-state'),table(['Model','Scenario wins','Mean regret / 100','Worst regret / 100'],rows.map(r=>[names.get(r.id)||r.id,format(r.winShare*100)+'%',format(r.meanRegret*100),format(r.worstRegret*100)]),'First 15 models by worst observed regret. All results are in the export.'));
 if(best.length>1){const cross=qualityBreakEven(best[0],best[1],s.constraints,s.weights);if(cross)result.append(el('p',`${best[0].model.name} vs ${best[1].model.name}: ${cross.drop===null?cross.note:format(cross.drop)+' quality points to cross the runner-up. '+cross.note}`,'field-hint'));}
 result.append(el('p',report.note,'field-hint'));
 const decision=await createDecision({models:s.models,constraints:s.constraints,workload:s.workload,weights:s.weights});
 if(ticket!==pending||original!==getState().analysis)return;
 lastReport={schema:'constraint-weight-stress/v1',decision,options,report};save.disabled=false;status.textContent=`${report.trials} scenarios · seed ${report.seed} · ${format(job.timing.computeMs)} ms computation.`;
 }catch(e){if(ticket===pending)status.textContent=e.name==='AbortError'?'Analysis superseded.':e.message;}finally{if(ticket===pending)run.disabled=false;}}
 return {readMethod,writeMethod,render,open:()=>{root.open=true;root.scrollIntoView({block:'start'});}};
}

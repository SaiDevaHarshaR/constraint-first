/* Actual SVG renderer in a minimal DOM double; geometry/events, not rendered pixels. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {scoreInterval} from '../engine/score-uncertainty.js';
import {candidateReadiness} from '../engine/discovery-readiness.js';
import { runCalculator } from '../engine/index.js';
import { SAMPLE_MODELS, DEFAULT_CONSTRAINTS as C, DEFAULT_WORKLOAD as W } from '../data/models.js';
const helper=fs.readFileSync(new URL('./ui-lab-dom.mjs',import.meta.url),'utf8');
const context=vm.createContext({console});
vm.runInContext(helper.slice(helper.indexOf('const decode ='),helper.indexOf("const root=new Element('body')")),context);
const create=tag=>vm.runInContext('new Element('+JSON.stringify(tag)+')',context);
const host=create('div');host.isConnected=true;host.getBoundingClientRect=()=>({width:600,height:300,left:0,top:0});
const head=create('head');const root=create('html');const queue=[];const picked=[];
Object.assign(context,{scoreInterval,candidateReadiness,document:{head,documentElement:root,getElementById:()=>null,createElement:create,createElementNS:(_,tag)=>create(tag)},ResizeObserver:class{observe(){}},MutationObserver:class{observe(){}},requestAnimationFrame:fn=>(queue.push(fn),queue.length),host,pick:id=>picked.push(id)});
const src=fs.readFileSync(new URL('../charts.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/export /g,'');vm.runInContext(src,context);
const chart=vm.runInContext('new TradeoffChart(host,{onSelect:pick})',context);
const flush=()=>{while(queue.length)queue.shift()();};
const boundary=key=>chart.background.querySelectorAll('line').find(e=>e.getAttribute('data-limit')===key);
const update=constraints=>{const r=runCalculator(SAMPLE_MODELS,constraints,W);chart.update({evaluatedModels:r.evaluatedModels,paretoFrontier:r.paretoFrontier,constraints,selectedId:r.rankedModels[0]?.model.id||null,mode:'cost-quality'});flush();};
update(C);assert.equal(boundary('budget').getAttribute('data-value'),'100');const oldX=Number(boundary('budget').getAttribute('x1'));assert.match(chart.background.textContent,/Budget \$100/);
update({...C,budget:40});assert.equal(boundary('budget').getAttribute('data-value'),'40');assert.ok(Number(boundary('budget').getAttribute('x1'))<oldX);assert.match(chart.background.textContent,/Budget \$40/);assert.equal(chart.points.get('demo/nova').getAttribute('aria-pressed'),'true');assert.match(chart.points.get('demo/atlas').className,/is-rejected/);
const rejectedPoint=chart.points.get('demo/atlas');rejectedPoint.dispatchEvent({type:'focus'});assert.equal(chart.tooltip.hidden,false);assert.match(chart.tooltip.textContent,/Budget: \$5 over/);assert.match(rejectedPoint.getAttribute('aria-label'),/Budget: \$5 over/);rejectedPoint.dispatchEvent({type:'blur'});assert.equal(chart.tooltip.hidden,true);
chart.points.get('demo/atlas').dispatchEvent({type:'click',stopPropagation(){}});assert.deepEqual(picked,['demo/atlas']);
chart.update({mode:'latency-quality'});flush();assert.equal(boundary('maxLatency').getAttribute('data-value'),'5');chart.update({mode:'cost-latency'});flush();assert.equal(boundary('budget').getAttribute('data-value'),'40');chart.update({mode:'3d'});flush();assert.equal(chart.points.size,4);
update({...C,budget:40,minQuality:95,maxLatency:3,requiredContext:200000,requiresOpenWeights:true});const point=chart.points.get('demo/atlas');point.dispatchEvent({type:'focus'});for(const reason of ['Budget: $5 over','Quality: 3 points below minimum','Latency: 1.1s over limit','Context: 72k tokens short','Open weights required'])assert.ok(chart.tooltip.textContent.includes(reason),reason);console.log('PASS (DOM double): V11.5 chart tooltip and keyboard label include all violated hard constraints.');
chart.update({evaluatedModels:[],paretoFrontier:[],constraints:{},selectedId:null,mode:'cost-quality'});flush();assert.equal(chart.points.size,0);assert.equal(boundary('budget'),undefined);
console.log('PASS: actual SVG renderer (DOM double), live budget line position/value, point status, selection callback, chart modes, invalid-state clearing.');

// V12: real plotted intervals, finite DOM size for large catalogs, selected-point preservation.
const many=Array.from({length:5000},(_,i)=>({...SAMPLE_MODELS[0],id:'fixture/'+i,name:'Fixture '+i,demo:false,quality_score:80+i/5000*20,input_price_per_million:1+i/5000*9,quality_evidence:{scale:'fixture-shared',n:100,confidence_level:.95,ci_low:79+i/5000*20,ci_high:Math.min(100,81+i/5000*20),ci_method:'Supplied test interval'}}));
const big=runCalculator(many,{...C,budget:1000,maxLatency:10,minQuality:0},W);
chart.update({evaluatedModels:big.evaluatedModels,paretoFrontier:big.paretoFrontier,constraints:{...C,budget:1000,maxLatency:10,minQuality:0},selectedId:'fixture/4999',mode:'cost-quality'});flush();
assert.equal(chart.points.size,800);assert.ok(chart.points.has('fixture/4999'));assert.equal(chart.allPositions.length,5000);assert.match(chart.summary.textContent,/800 \/ 5000 plotted/);assert.equal([...chart.points.values()].filter(p=>p.getAttribute('tabindex')==='0').length,1);assert.ok(chart.background.querySelectorAll('.chart-ci').length>0);
assert.equal(chart.tools.querySelector('button').getAttribute('aria-pressed'),'false');chart.tools.querySelector('button').dispatchEvent({type:'click'});assert.equal(chart.tools.querySelector('button').getAttribute('aria-pressed'),'true');
chart.update({mode:'3d'});flush();assert.equal(chart.tools.querySelectorAll('button').length,7);
console.log('PASS: V12 chart bounds DOM to800/5000, preserves selected candidate, retains all brushable positions, renders supplied intervals and accessible orbit controls.');

// V15: overlapping points remain reachable without a pointer in every view.
const identical=Array.from({length:3},(_,i)=>({...SAMPLE_MODELS[0],id:'overlap/'+i,name:'Overlapping fixture '+i}));
const overlap=runCalculator(identical,C,W);
chart.update({evaluatedModels:overlap.evaluatedModels,paretoFrontier:overlap.paretoFrontier,constraints:C,selectedId:'overlap/0',mode:'cost-quality'});flush();
chart.moveFocus({key:'PageDown',preventDefault(){}},'overlap/0');assert.equal(chart.focusId,'overlap/1');
chart.moveFocus({key:'PageUp',preventDefault(){}},'overlap/0');assert.equal(chart.focusId,'overlap/2');
chart.update({mode:'3d'});flush();chart.key({key:'PageDown',preventDefault(){}});assert.equal(chart.focusId,'overlap/0');
const next=chart.tools.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Select next plotted model');
next.dispatchEvent({type:'click'});assert.equal(picked.at(-1),'overlap/1');assert.match(chart.live.textContent,/Selected Overlapping fixture 1/);

// An actual recorded response profile supplies the selected statistic's band.
const measured={...SAMPLE_MODELS[0],id:'measured/fixture',name:'Measured fixture',demo:false,latency_mode:'empirical_distribution',latency_profiles:[{
  id:'exact-scope',source:'Recorded synthetic test fixture',method:'Total response time',model_id:'measured/fixture',date:'2026-12-11T10:00:00Z',measurement_kind:'end_to_end',
  workload_scope:{avgResponseTokens:200,promptP50Tokens:null,promptP95Tokens:null,peakQps:0,concurrentUsers:0},conditions:{network_included:true},
  response_samples:[1,2,3,4].map(latency_seconds=>({latency_seconds,success:true})),
  intervals:{mean:{low:1.5,high:3.5,n:4,confidence:.95,method:'Explicit test interval for the recorded mean'}}
}]};
const measuredConstraints={...C,evidencePolicy:{mode:'explore',asOf:'2026-12-12T12:00:00Z'}};
const observed=runCalculator([measured],measuredConstraints,W);assert.equal(observed.success,true);assert.equal(observed.evaluatedModels[0].estimatedLatency,2.5);
chart.update({evaluatedModels:observed.evaluatedModels,paretoFrontier:observed.paretoFrontier,constraints:measuredConstraints,selectedId:measured.id,mode:'latency-quality'});flush();
let band=chart.background.querySelector('.chart-response-ci');assert.ok(band);assert.match(band.getAttribute('d'),/H/);assert.match(band.textContent,/95%.*1.5–3.5s.*n=4/);
chart.showTooltip(observed.evaluatedModels[0],null,chart.renderedPositions[0]);assert.match(chart.tooltip.textContent,/Not a predicted range for individual requests/);
chart.update({mode:'cost-latency'});flush();band=chart.background.querySelector('.chart-response-ci');assert.ok(band);assert.match(band.getAttribute('d'),/V/);
const changedLoad=runCalculator([measured],measuredConstraints,{...W,peakQps:10});
chart.update({evaluatedModels:changedLoad.evaluatedModels,paretoFrontier:changedLoad.paretoFrontier});flush();assert.equal(chart.background.querySelector('.chart-response-ci'),null,'a different workload must not inherit a measured confidence band');
console.log('PASS: V15 coincident-point keyboard traversal in 2D/3D, model selection controls, exact-statistic response confidence bands and workload mismatch rejection.');

const {readFileSync}=await import('node:fs');const {attachRecord,cohortConstraints}=await import('../engine/evidence-cohort.js');
const pack=JSON.parse(readFileSync(new URL('../data/aider-evidence.json',import.meta.url)));const source=pack.records.find(r=>r.catalog_ids.length&&r.quality.evidence.ci_low!==null&&r.quality.evidence.confidence_level);
const real={...SAMPLE_MODELS[0],id:source.catalog_ids[0],name:'Published endpoint association fixture',demo:false,quality_score:null,quality_evidence:null,ttft_ms:null,output_tokens_per_second:null};
const attached=attachRecord(real,{record:source,snapshot:pack.snapshot});const named=cohortConstraints({...C,minQuality:0},{dimension:source.quality.dimension,scale:source.quality.evidence.scale});const analysis=runCalculator([attached],named,W);assert.equal(analysis.rankedModels.length,0);
chart.update({evaluatedModels:analysis.evaluatedModels,paretoFrontier:analysis.paretoFrontier,constraints:named,selectedId:attached.id,mode:'cost-quality'});flush();const whisker=chart.background.querySelector('.chart-quality-ci');assert.ok(whisker);assert.equal(Number(whisker.getAttribute('data-low')),source.quality.evidence.ci_low);assert.equal(Number(whisker.getAttribute('data-high')),source.quality.evidence.ci_high);assert.match(whisker.textContent,/Wilson/);assert.match(chart.summary.textContent,/1 with intervals/);chart.showTooltip(analysis.evaluatedModels[0],null,chart.renderedPositions[0]);assert.match(chart.tooltip.textContent,/Provisional discovery fit range/);assert.match(chart.tooltip.textContent,/not a production score/);
console.log('PASS published Aider Wilson interval is plotted at original bounds for unqualified candidate, with discovery-only score range; no latency invented.');

/* Runs actual app handlers with a small DOM double, engine and sample data.
   No external calls. Not a rendered-browser/layout test. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import * as engine from '../engine/index.js';
import * as data from '../data/models.js';
import { constraintIssues } from '../charts.js';
import * as ui from '../engine/ui-state.js';

const helper = fs.readFileSync(new URL('./ui-lab-dom.mjs', import.meta.url), 'utf8');
const context = vm.createContext({ console, URL, Blob, structuredClone, Intl, Date, Math, ...engine, ...data, ...ui, constraintIssues });
vm.runInContext(helper.slice(helper.indexOf('const decode ='), helper.indexOf("const root=new Element('body')")), context);
vm.runInContext(`
  const basicMatches=Element.prototype.matches;
  Element.prototype.matches=function(s){const m=s.match(/^(\\w+)(\\[.*\\])$/);return m?basicMatches.call(this,m[1])&&basicMatches.call(this,m[2]):basicMatches.call(this,s)};
  Element.prototype.removeAttribute=function(k){delete this.attrs[k]};
  Element.prototype.closest=function(s){let n=this;while(n&&!n.matches(s))n=n.parentNode;return n};
  Element.prototype.prepend=function(...nodes){for(const n of nodes.reverse()){if(n.parentNode)n.remove();n.parentNode=this;this.childNodes.unshift(n)}};
  Element.prototype.showModal=function(){this.open=true;this.modal=true;this.setAttribute('open','')};
  Element.prototype.show=function(){this.open=true;this.modal=false;this.setAttribute('open','')};
  Element.prototype.close=function(){this.open=false;this.modal=false;this.removeAttribute('open')};
  Element.prototype.getBoundingClientRect=function(){return{left:0,top:0,right:600,bottom:600,width:600,height:600}};
  Element.prototype.scrollIntoView=function(){};
  Element.prototype.reset=function(){for(const n of [...this.querySelectorAll('input'),...this.querySelectorAll('select'),...this.querySelectorAll('textarea')]){n._value=n.tagName==='SELECT'?undefined:n.attrs.value||'';n.checked=false}};
  Element.prototype.setCustomValidity=function(value){this.validationMessage=value};
  Element.prototype.reportValidity=function(){return !this.validationMessage};
  Object.defineProperty(Element.prototype,'valueAsNumber',{get(){return this.value===''?NaN:Number(this.value)}});
  Object.defineProperty(Element.prototype,'lastElementChild',{get(){return this.children.at(-1)||null}});
`, context);
const container = vm.runInContext("new Element('root')", context);
container.innerHTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const html = container.querySelector('html'), body = container.querySelector('body');
const setup = element => { element.checked ??= false; element.style.setProperty = (k, v) => { element.style[k] = String(v); }; return element; };
const walk = element => { setup(element); element.children.forEach(walk); }; walk(container);
const createElement = tag => setup(vm.runInContext('new Element(' + JSON.stringify(tag) + ')', context));
const document = { documentElement: html, body, getElementById: id => container.querySelector('#' + id), querySelector: s => container.querySelector(s), querySelectorAll: s => container.querySelectorAll(s), createElement, createElementNS: (_, tag) => createElement(tag), createTextNode: text => { const n = createElement('#text'); n._text = String(text); return n; }, addEventListener() {} };
html.clientWidth=1440;
const window = { innerHeight:1000, scrollTo(){}, listeners: {}, addEventListener(n, fn) { (this.listeners[n] ||= []).push(fn); }, dispatchEvent(event) { for (const fn of this.listeners[event.type] || []) fn(event); } };
const storage = new Map(), blobs = [], chartUpdates = [];
const timers = new Map(); let timerId = 0;
Object.assign(context, { document, window, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)) }, location: { hash: '' }, history: { replaceState() {} }, matchMedia: () => ({ matches:false }), CustomEvent: class { constructor(type,options) { this.type=type;Object.assign(this,options); } }, requestAnimationFrame: fn => { fn(0); return 1; }, setTimeout: (fn,ms) => { const id=++timerId;if(ms<=1000)timers.set(id,setTimeout(fn,1));return id; }, clearTimeout: id => { clearTimeout(timers.get(id));timers.delete(id); }, TradeoffChart: class { constructor(container,options){this.container=container;this.options=options;}update(value){chartUpdates.push(value);} }, initLab: options => { context.labOptions=options;return {hasActiveJob:()=>false,openWithModel:async()=>false,refreshCatalog:async()=>[],connectionChanged(){}}; } });
context.URL = class extends URL { static createObjectURL(blob) { blobs.push(blob); return 'blob:qa-' + blobs.length; } static revokeObjectURL(){} };
const guideSource=fs.readFileSync(new URL('../assets/onboarding.js',import.meta.url),'utf8').replace(/export /g,'');
vm.runInContext(guideSource,context);
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'');
vm.runInContext(source,context);
const $=id=>document.getElementById(id);
const run=code=>vm.runInContext(code,context);
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
const submit=id=>$(id).dispatchEvent({type:'submit',preventDefault(){}});
const change=id=>{ $('calculator-form').dispatchEvent({type:'input',target:$(id)}); };

assert.equal($('candidate-rows').children.length,4);
assert.match($('recommendation-content').textContent,/Atlas/);
assert.equal(chartUpdates.at(-1).mode,'cost-quality');
assert.equal(context.labOptions.getEvidence().candidates.length,4);
await $('theme-toggle').click();assert.equal(html.dataset.theme,'light');assert.equal(storage.get('constraint.theme.v9'),'light');
await $('theme-toggle').click();assert.equal(html.dataset.theme,'dark');
$('budget').value='40';change('budget');assert.match($('recommendation-content').textContent,/Nova/);assert.doesNotMatch($('recommendation-content').querySelector('.recommendation-title').textContent,/Atlas/);assert.equal(chartUpdates.at(-1).constraints.budget,40);assert.equal(chartUpdates.at(-1).selectedId,'demo/nova');
$('budget').value='1';change('budget');await tick();assert.match($('recommendation-content').textContent,/No models meet all hard limits/);assert.equal($('rejected-details').hidden,false);
$('budget').value='';change('budget');await tick();assert.equal($('input-errors').hidden,false);assert.equal($('candidate-rows').children.length,0);assert.match($('recommendation-content').textContent,/Correct your inputs/);assert.throws(()=>context.labOptions.getEvidence());
$('budget').value='100';change('budget');await tick();assert.equal($('input-errors').hidden,true);assert.equal($('candidate-rows').children.length,4);
await $('add-model').click();assert.equal($('model-dialog').open,true);
$('model-name').value='QA <script>model</script>';
for(const [id,value] of Object.entries({'model-input-price':1,'model-output-price':2,'model-quality':99,'model-ttft':50,'model-speed':100,'model-context':128000}))$(id).value=value;
$('model-open').value='true';submit('model-form');
assert.equal($('model-dialog').open,false);assert.equal($('candidate-rows').children.length,5);assert.match($('recommendation-content').textContent,/QA <script>model<\/script>/);assert.equal($('recommendation-content').querySelectorAll('script').length,0);
assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).models.length,5);
run('navigate("compare")');assert.equal($('compare-view').hidden,false);assert.match($('comparison-content').textContent,/Monthly estimate/);
run('toggleComparison(models.at(-1))');assert.equal($('comparison-count').textContent,'3 / 6 selected');
await $('add-model').click();$('model-name').value='Unknown evidence';submit('model-form');
assert.match($('candidate-rows').textContent,/Unknown metrics/);assert.equal(context.labOptions.getEvidence().candidates.length,5);
run('editModel(models.at(-1))');await $('model-remove').click();assert.equal($('candidate-rows').children.length,5);
run('editModel(models.at(-1))');$('model-quality').value='98';submit('model-form');assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).models.at(-1).quality_score,98);
await $('export-json').click();const exported=JSON.parse(await blobs.at(-1).text());assert.equal(exported.version,9);assert.equal(exported.models.length,5);assert.equal(exported.results.length,5);
await $('export-csv').click();const csv=await blobs.at(-1).text();assert.match(csv,/Estimated response seconds/);assert.match(csv,/QA <script>model<\/script>/);
for(const mode of ['latency-quality','cost-latency','3d','cost-quality']) { const tab=document.querySelectorAll('[data-mode]').find(t=>t.dataset.mode===mode);await tab.click();assert.equal(tab.getAttribute('aria-selected'),'true');assert.equal(chartUpdates.at(-1).mode,mode); }
submit('calculator-form');assert.equal($('run-analysis').disabled,false);assert.match($('workspace-status').textContent,/Analysis updated/);
for(const view of ['playground','evaluations','select']){run('navigate('+JSON.stringify(view)+')');assert.equal($(view+'-view').hidden,false);}
await $('motion-toggle').click();assert.equal(html.dataset.motion,'off');assert.equal($('motion-toggle').getAttribute('aria-pressed'),'false');
console.log('PASS (DOM double): startup/default recommendation, both themes, persisted values, invalid input clearing, no-match handling, model add/edit/remove and unknowns, text safety, comparison, JSON/CSV export, chart tabs, submit completion, four-view navigation and motion toggle.');
console.log('Chart rendering and all visual layout require a real browser; the chart was stubbed in this handler test.');

assert.equal($('candidate-rows').querySelectorAll('.guide-demo-tag').length,4);
await $('remove-demos').click();assert.equal($('candidate-rows').children.length,1);assert.match($('candidate-rows').textContent,/QA <script>model/);assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).models.length,1);assert.equal($('restore-demos').hidden,false);
await $('restore-demos').click();assert.equal($('candidate-rows').children.length,5);assert.equal($('restore-demos').hidden,true);assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).models.filter(m=>m.demo).length,4);
console.log('PASS (DOM double): demo labels, removal, restoration, preservation of custom model, and local persistence.');

// V11.4 feedback regressions: use the exact original demo catalog and actual handlers.
run('models=structuredClone(SAMPLE_MODELS); comparison.clear(); inspectionActive=false; writeInputs(DEFAULT_CONSTRAINTS,DEFAULT_WORKLOAD); setPriorityPreset("balanced"); $("ranking-mode").value="balanced"; analyze()');
$('budget').value='40';change('budget');const updateCount=chartUpdates.length;$('calculator-form').dispatchEvent({type:'change',target:$('budget')});assert.equal(chartUpdates.length,updateCount,'duplicate blur does not replace results');
assert.match($('recommendation-content').querySelector('.recommendation-title').textContent,/Nova/);
run('selectModel("demo/atlas")');assert.match($('recommendation-content').querySelector('.inspection-main').textContent,/Outside your hard limits/);assert.match($('recommendation-content').querySelector('.top-fit-summary').textContent,/Nova/);
$('budget').value='1';change('budget');assert.match($('recommendation-content').textContent,/No models meet all hard limits/);assert.match($('recommendation-content').textContent,/Raise monthly budget to \$28/);await $('recommendation-content').querySelector('.relaxation-option').querySelector('button').click();assert.equal($('budget').value,'28');assert.match($('recommendation-content').querySelector('.recommendation-title').textContent,/Nova/);
await $('apply-support-example').click();assert.equal($('inputTokens').value,'15000000');assert.equal($('outputTokens').value,'5000000');assert.equal($('avgRespTokens').value,'100');
$('ranking-mode').value='quality';change('ranking-mode');assert.equal($('weight-quality-value').textContent,'75%');$('weight-cost').value='50';change('weight-cost');assert.equal($('ranking-mode').value,'custom');assert.equal(JSON.parse(storage.get('constraint.workspace.v9')).priorityValues.cost,50);
run('editModel(models[0])');$('model-quality').value='93';submit('model-form');assert.match($('candidate-rows').children[0].textContent,/Modified demo/);run('editModel(models[0])');$('model-quality').value='92';submit('model-form');assert.equal($('candidate-rows').children[0].querySelector('.modified-demo'),null);
run('comparison.clear(); renderCompare()');assert.match($('comparison-content').textContent,/Your comparison starts here/);const choose=$('comparison-content').querySelectorAll('button').find(x=>x.textContent==='Select 2 from workspace');await choose.click();assert.equal($('comparison-count').textContent,'2 / 6 selected');
console.log('PASS (DOM double): V11.4 live recalculation without duplicate blur render, rejected-model inspection, no-match apply, realistic workload example, normalized custom weights, modified-demo labels and actionable comparison empty state.');

// V11.5: precise single-fit suggestion, transparent scores, visible priorities, non-modal tour.
run('models=structuredClone(SAMPLE_MODELS); inspectionActive=false; writeInputs(DEFAULT_CONSTRAINTS,DEFAULT_WORKLOAD); setPriorityPreset("balanced"); $("ranking-mode").value="balanced"; navigate("select"); analyze()');
$('budget').value='40';change('budget');
assert.match($('recommendation-content').querySelector('.single-fit-tip').textContent,/budget to \$45.*Atlas/);
assert.equal($('budget').value,'40','suggestion never changes hard limits');
const rows=[...$('candidate-rows').children];
assert.equal(rows.find(r=>r.dataset.modelId==='demo/atlas').querySelector('.candidate-score').textContent,'—');
const actualScore=run('analysis.rankedModels[0].weightedScore*100');assert.equal(rows.find(r=>r.dataset.modelId==='demo/nova').querySelector('.candidate-score').textContent,actualScore.toLocaleString('en-US',{maximumFractionDigits:2}));
assert.equal($('summary-weight-quality').textContent,'40%');assert.equal($('summary-weight-cost').textContent,'30%');assert.equal($('summary-weight-latency').textContent,'30%');
$('weight-latency').value='60';change('weight-latency');assert.match($('summary-weight-latency').textContent,/46.15%/);assert.equal($('summary-weight-latency').textContent,$('weight-latency-value').textContent);
await $('welcome-tour').click();assert.equal($('tour-dialog').hidden,false);assert.equal($('tour-dialog').tagName,'DIV');assert.equal($('budget').value,'40');assert.match($('tour-copy').textContent,/50,000/);
$('budget').value='42';change('budget');assert.equal($('tour-dialog').hidden,false);assert.match($('live-update-status').textContent,/\$42/);
await $('tour-try').click();assert.equal($('inputTokens').value,'15000000');assert.equal($('scenario').value,'support50k');assert.equal($('tour-dialog').hidden,false);assert.match($('tour-title').textContent,/practice models/);await $('tour-skip').click();assert.equal($('tour-dialog').hidden,true);
$('scenario').value='support50k';$('scenario').dispatchEvent({type:'change'});assert.equal($('avgRespTokens').value,'100');
console.log('PASS (DOM double): V11.5 exact single-fit suggestion, no silent limit changes, candidate weighted scores, all-three priority summary, preset and opt-in non-modal tour.');

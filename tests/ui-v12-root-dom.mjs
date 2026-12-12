/* Actual V12 app modules/handlers in a small DOM double. No browser layout or live API claim.
   Run: node tests/ui-v12-root-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {webcrypto} from 'node:crypto';
import {performance} from 'node:perf_hooks';
const rootDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const helper=fs.readFileSync(new URL('./lab-v12-dom.mjs',import.meta.url),'utf8');
const context=vm.createContext({console,URL,Blob,TextEncoder,TextDecoder,AbortController,crypto:webcrypto,performance,CompressionStream,DecompressionStream,atob,btoa});
vm.runInContext(helper.slice(helper.indexOf('const decode ='),helper.indexOf("const root=new Element('body')")),context);
vm.runInContext(`
const matchSimple=function(el,s){
  if(s==='*')return true;
  if(s.endsWith(':modal'))return el.modal&&matchSimple(el,s.slice(0,-6));
  if(s.endsWith(':checked'))return el.checked&&matchSimple(el,s.slice(0,-8));
  const tag=s.match(/^[a-zA-Z][\\w-]*/);if(tag&&el.tagName!==tag[0].toUpperCase())return false;
  const id=s.match(/#([\\w-]+)/);if(id&&el.id!==id[1])return false;
  for(const m of s.matchAll(/\\.([\\w-]+)/g))if(!el.classList.contains(m[1]))return false;
  for(const m of s.matchAll(/\\[([^=\\]\\s]+)(?:=['"]?([^'"\\]]*)['"]?)?\\]/g)){
    const key=m[1],v=key.startsWith('data-')?el.dataset[key.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase())]:key==='id'?el.id:key==='hidden'?el.hidden?'':null:key==='checked'?el.checked?'':null:el.getAttribute(key);
    if(m[2]===undefined){if(v===null||v===undefined)return false;}else if(v!==m[2])return false;
  }
  return true;
};
Element.prototype.matches=function(selector){return selector.split(',').some(s=>{const bits=s.trim().split(/\\s+(?![^\\[]*\\])/).filter(Boolean);let n=this;if(!matchSimple(n,bits.pop()))return false;while(bits.length){let bit=bits.pop();if(bit==='>'){bit=bits.pop();n=n.parentNode;if(!n||!matchSimple(n,bit))return false;}else{n=n.parentNode;while(n&&!matchSimple(n,bit))n=n.parentNode;if(!n)return false;}}return true;});};
Element.prototype.removeAttribute=function(k){delete this.attrs[k];if(k==='open')this.open=false;};
Element.prototype.closest=function(s){let n=this;while(n&&!n.matches(s))n=n.parentNode;return n;};
Element.prototype.prepend=function(...nodes){for(let n of nodes.reverse()){if(typeof n==='string'){const t=new Element('#text');t._text=n;n=t;}if(n.parentNode)n.remove();n.parentNode=this;this.childNodes.unshift(n);}};
Element.prototype.insertBefore=function(n,target){if(!target){this.append(n);return n;}if(n.parentNode)n.remove();const i=this.childNodes.indexOf(target);if(i<0)throw Error('insertBefore target not found');n.parentNode=this;this.childNodes.splice(i,0,n);return n;};
Element.prototype.replaceWith=function(...nodes){this.before(...nodes);this.remove();};
Element.prototype.showModal=function(){this.open=true;this.modal=true;this.setAttribute('open','');};
Element.prototype.show=function(){this.open=true;this.modal=false;this.setAttribute('open','');};
Element.prototype.close=function(){this.open=false;this.modal=false;this.removeAttribute('open');};
Element.prototype.getBoundingClientRect=function(){return {left:0,top:0,right:600,bottom:600,width:600,height:600};};
Element.prototype.reset=function(){for(const n of this.querySelectorAll('input,select,textarea')){n._value=n.tagName==='SELECT'?undefined:n.attrs.value||'';n.checked=false;}};
Element.prototype.setCustomValidity=function(v){this.validationMessage=v;};Element.prototype.reportValidity=function(){return !this.validationMessage;};
Object.defineProperty(Element.prototype,'value',{get(){if(this._value!==undefined)return this._value;if(this.tagName==='SELECT')return (this.children.find(c=>c.selected)||this.children[0])?.value||'';return '';},set(v){const value=String(v??'');this._value=this.type==='number'&&(value===''||!Number.isFinite(Number(value)))?'':value;}});
Object.defineProperty(Element.prototype,'selectedIndex',{get(){return this.options.findIndex(o=>o.value===this.value);},set(i){this._value=this.options[i]?.value||'';}});
for(const [p,f]of Object.entries({firstChild:()=>0,lastChild:()=>-1,firstElementChild:()=>0,lastElementChild:()=>-1}))Object.defineProperty(Element.prototype,p,{get(){return (p.includes('Element')?this.children:this.childNodes).at(f())||null;}});
Object.defineProperty(Element.prototype,'previousElementSibling',{get(){if(!this.parentNode)return null;const list=this.parentNode.children;return list[list.indexOf(this)-1]||null;}});
Object.defineProperty(Element.prototype,'parentElement',{get(){return this.parentNode;}});
Object.defineProperty(Element.prototype,'content',{get(){return this.attrs.content||'';},set(v){this.attrs.content=String(v);}});
Element.prototype.contains=function(n){return n===this||this.children.some(c=>c.contains(n));};
const structuredClone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
`,context);
const container=vm.runInContext("new Element('root')",context);
container.innerHTML=fs.readFileSync(path.join(rootDir,'index.html'),'utf8');
const html=container.querySelector('html'),body=container.querySelector('body');
const setup=e=>{e.checked??=false;return e;};
const visit=e=>{setup(e);e.children.forEach(visit);};visit(container);
const createElement=tag=>setup(vm.runInContext('new Element('+JSON.stringify(tag)+')',context));
const document={documentElement:html,body,activeElement:null,getElementById:id=>container.querySelector('#'+id),querySelector:s=>container.querySelector(s),querySelectorAll:s=>container.querySelectorAll(s),createElement,createElementNS:(_,tag)=>createElement(tag),createTextNode:text=>{const e=createElement('#text');e._text=String(text);return e;},addEventListener(){}};
const guestMeta=createElement('meta');guestMeta.setAttribute('name','workspace-mode');guestMeta.content='guest';container.querySelector('head').append(guestMeta);
const window={innerHeight:1000,innerWidth:1440,listeners:{},scrollTo(){},open(){},print(){},prompt(){return null;},addEventListener(n,fn){(this.listeners[n]||=[]).push(fn);},dispatchEvent(e){for(const fn of this.listeners[e.type]||[])fn(e);}};
const storage=new Map(),sessions=new Map(),blobs=[],chartUpdates=[],requests=[],clipboard=[];
const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},sessionStorage={getItem:k=>sessions.get(k)??null,setItem:(k,v)=>sessions.set(k,String(v)),removeItem:k=>sessions.delete(k)};
let tid=0;const timers=new Map();
const timeout=(fn,ms)=>{const id=++tid;if(ms<=1000)timers.set(id,setTimeout(fn,1));return id;};
const location={href:'http://localhost:8000/',hash:'',port:'8000',origin:'http://localhost:8000'};
const fetch=async(url,options={})=>{const pathname=new URL(url,location.href).pathname;requests.push({pathname,body:options.body?JSON.parse(options.body):undefined});const response=x=>({ok:true,status:200,json:async()=>x});
  if(pathname==='/health')return response({version:'12.0',account_mode:'multi',guest:true,key_configured:false});
  if(pathname==='/models')return response({count:1,stale:false,fetched_at:'2026-12-12T00:00:00Z',models:[{id:'fixture/catalog:free',name:'Catalog test fixture',provider:'Test',context_window:128000,input_price_per_million:0,output_price_per_million:0,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:null,demo:false,free_to_run:true,executable:true}]});
  throw Error('Unmocked request '+pathname);
};
Object.assign(context,{document,window,localStorage,sessionStorage,location,fetch,navigator:{clipboard:{writeText:async t=>clipboard.push(t)}},history:{replaceState:(_s,_t,href)=>{location.hash=href?.startsWith('#')?href:'';location.href=location.origin+'/'+location.hash;}},confirm:()=>true,Node:vm.runInContext('Element',context),Option:vm.runInContext('Option',context),matchMedia:()=>({matches:false,addEventListener(){}}),CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},Event:class{constructor(type){this.type=type;}},requestAnimationFrame:fn=>{fn(0);return 1;},cancelAnimationFrame(){},setTimeout:timeout,clearTimeout:id=>{clearTimeout(timers.get(id));timers.delete(id);},setInterval:()=>++tid,clearInterval(){}});
window.matchMedia=context.matchMedia;
context.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture-'+blobs.length;}static revokeObjectURL(){}};
const moduleCache=new Map();context.__modules={};
function loadModule(file){
  const name=path.relative(rootDir,file).replaceAll(path.sep,'/');if(moduleCache.has(name))return name;
  let code=fs.readFileSync(file,'utf8');moduleCache.set(name,true);
  code=code.replace(/^import\s+(\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"];?\s*$/gm,(_,bindings,relative)=>{const dep=loadModule(path.resolve(path.dirname(file),relative.split('?')[0]));return `const ${bindings}=__modules[${JSON.stringify(dep)}];`;});
  const exports=[...code.matchAll(/^export (?:async )?(?:const|let|var|function|class)\s+(\w+)/gm)].map(m=>m[1]);code=code.replace(/^export /gm,'');
  if(name==='charts.js'){exports.splice(exports.indexOf('TradeoffChart'),1);code+='\nclass ChartStub{constructor(host,options){this.host=host;this.options=options;}update(data){__chartUpdates.push({...__chartUpdates.at(-1),...data});}}\nconst TradeoffChartStub=ChartStub;';}
  const members=exports.join(',')+(name==='charts.js'?',TradeoffChart:TradeoffChartStub':'');
  vm.runInContext(`__modules[${JSON.stringify(name)}]=(()=>{\n${code}\nreturn {${members}};})();`,context,{filename:name});return name;
}
context.__chartUpdates=chartUpdates;
loadModule(path.join(rootDir,'app.js'));
const $=id=>document.getElementById(id),tick=()=>new Promise(resolve=>setTimeout(resolve,20));
const change=id=>$('calculator-form').dispatchEvent({type:'input',target:$(id)});
const submit=id=>$(id).dispatchEvent({type:'submit',preventDefault(){}});
const byText=(host,text)=>host.querySelectorAll('button').find(b=>b.textContent===text);
await tick();
if(!$('input-errors').hidden)console.log('INPUT ERRORS:', $('input-errors').textContent, ['budget','quality','maxLatency','requiredContext','quality-dimension','assume-p95ResponseTokens','weight-quality','weight-cost','weight-latency'].map(id=>[id,$(id)?.value,$(id)?.valueAsNumber]));
assert.equal($('candidate-rows').children.length,0);assert.match($('recommendation-content').textContent,/Add your first model/);
await $('restore-demos').click();assert.equal($('candidate-rows').children.length,4);assert.match($('recommendation-content').querySelector('.recommendation-title').textContent,/Atlas/);
assert.equal($('assume-p95ResponseTokens').value,'');assert.equal($('input-errors').hidden,true);
$('budget').value='40';change('budget');assert.equal(chartUpdates.at(-1).constraints.budget,40);assert.match($('recommendation-content').querySelector('.recommendation-title').textContent,/Nova/);
assert.match($('recommendation-content').querySelector('.score-breakdown').textContent,/quality.*cost.*latency/i);assert.match($('diagnostic-score').textContent,/No candidate-pool/);
await $('apply-support-example').click();assert.equal($('inputTokens').value,'15000000');assert.equal($('avgRespTokens').value,'100');assert.match($('recommendation-content').querySelector('.recommendation-title').textContent,/Nova/);assert.equal(chartUpdates.at(-1).evaluatedModels.find(r=>r.model.id===chartUpdates.at(-1).selectedId).monthlyCost,70);
for(const name of ['sensitivity','uncertainty','gaps','portfolio','score']){await $('diagnostic-tab-'+name).click();assert.equal($('diagnostic-tab-'+name).getAttribute('aria-selected'),'true');assert.equal($('diagnostic-'+name).hidden,false);}
$('scenario-name').value='Support 100';await $('scenario-save').click();$('budget').value='200';change('budget');$('scenario-name').value='Support 200';await $('scenario-save').click();$('scenario-left').value='0';$('scenario-right').value='1';await $('scenario-diff').click();assert.match($('scenario-output').textContent,/Support 100/);assert.match($('scenario-output').textContent,/Support 200/);
// Export the actual chosen split, not a single-model winner template.
await $('diagnostic-tab-portfolio').click();$('portfolio-primary').value='demo/nova';$('portfolio-secondary').value='demo/sage';$('portfolio-share').value='35';$('portfolio-fallback').value='15';$('portfolio-share').closest('.research-fields').dispatchEvent({type:'input',target:$('portfolio-share')});assert.equal($('portfolio-export').disabled,false);await $('portfolio-export').click();
const routingPlan=JSON.parse(await blobs.at(-1).text());assert.equal(routingPlan.schema,'constraint-routing-plan/v1');assert.equal(routingPlan.enabled,false);assert.equal(routingPlan.operational_status,'simulation_only');assert.deepEqual(routingPlan.traffic,[{model_id:'demo/nova',share:.35},{model_id:'demo/sage',share:.65}]);assert.equal(routingPlan.fallback.primary_failure_rate,.15);assert.equal(routingPlan.fallback.from_model_id,'demo/nova');assert.equal(routingPlan.fallback.to_model_id,'demo/sage');assert.equal(routingPlan.fallback.mode,'serial');assert.equal(routingPlan.estimates.routed_quality,null);assert.ok(Math.abs(routingPlan.estimates.monthly_cost_usd-161.4875)<1e-8);assert.equal(routingPlan.decision_envelope.snapshot.models.length,4);assert.equal(routingPlan.decision_sha256,routingPlan.decision_envelope.sha256);assert.equal(routingPlan.includes_fictional,true);
vm.runInContext('globalThis.__routingPlan=JSON.parse('+JSON.stringify(JSON.stringify(routingPlan))+');',context);await vm.runInContext('__modules["assets/decision-artifact.js"].verifyDecision(__routingPlan.decision_envelope)',context);assert.equal(await vm.runInContext('(()=>{const {plan_sha256,...content}=__routingPlan;return __modules["assets/decision-artifact.js"].sha256(content);})()',context),routingPlan.plan_sha256);
// Capture the full reproducible evidence before changing a model.
await byText($('decisions-view'),'Capture current decision').click();assert.match($('decisions-view').textContent,/HASH VERIFIED/);const records=JSON.parse(storage.get('constraint.decisions.v12'));assert.equal(records.length,1);assert.equal(records[0].envelope.snapshot.models.length,4);
await byText($('decisions-view'),'Share exact snapshot').click();assert.equal(clipboard.length,1);assert.match(clipboard[0],/#decision=v1\./);
await byText($('decisions-view'),'Open locked snapshot').click();assert.equal($('budget').disabled,true);assert.equal($('shared-scenario-banner').hidden,false);assert.match($('shared-scenario-banner').textContent,/exact evidence/);await byText($('shared-scenario-banner'),'Unlock and edit').click();assert.equal($('budget').disabled,false);
// New real model switches off fictional ranking; provenance and dimensions are explicit.
await $('add-model').click();$('model-name').value='Measured fixture model';
for(const [id,value] of Object.entries({'model-input-price':1,'model-output-price':2,'model-quality':90,'model-ttft':100,'model-speed':100,'model-context':128000}))$(id).value=value;
$('model-quality-scale').value='test-overall-v1';$('model-quality-source').value='Local fixture';$('model-quality-method').value='Exact match';$('model-license').value='License from fixture, unverified';$('model-residency').value='User-supplied region';$('model-price-region').value='us';$('model-price-url').value='https://provider.example/pricing';$('model-price-date').value='2026-12-12';$('model-latency-conditions').value='10-case local fixture, single request';$('model-quality-dimensions').value=JSON.stringify({coding:{score:95,evidence:{scale:'coding-set-v1',method:'exact match',source:'local fixture'}}});submit('model-form');assert.equal($('model-dialog').open,false);assert.match($('recommendation-content').textContent,/Measured fixture/);const stored=JSON.parse(storage.get('constraint.workspace.v9')).models.find(m=>m.name==='Measured fixture model');assert.equal(stored.governance.license,'License from fixture, unverified');assert.equal(stored.pricing_region,'us');
$('quality-dimension').value='safety';change('quality-dimension');assert.match($('evidence-strip').textContent,/0\/1 with supplied safety quality/);await byText($('decisions-view'),'Capture current decision').click();const downloadsBeforeInvalidTemplate=blobs.length;await byText($('decisions-view'),'Export single-model policy template').click();assert.equal(blobs.length,downloadsBeforeInvalidTemplate);assert.match($('review-status').textContent,/No qualified model/);
$('quality-dimension').value='coding';$('quality-scale').value='coding-set-v1';change('quality-dimension');assert.equal(chartUpdates.at(-1).evaluatedModels.find(r=>r.model.id===chartUpdates.at(-1).selectedId).effectiveQuality,95);assert.match($('recommendation-content').textContent,/95/);assert.match($('evidence-strip').textContent,/1\/1 with supplied coding quality/);
await $('export-json').click();const exported=JSON.parse(await blobs.at(-1).text());assert.equal(exported.snapshot.schema,'constraint-decision');assert.equal(exported.snapshot.engine_version,'12.0.0');assert.equal(exported.snapshot.models.length,1);assert.equal(exported.snapshot.inputs.constraints.qualityDimension,'coding');assert.match(exported.sha256,/^[a-f0-9]{64}$/);
const ids=container.querySelectorAll('[id]').map(n=>n.id);assert.equal(new Set(ids).size,ids.length,'mounted DOM IDs must be unique');
assert.equal(requests.some(r=>r.pathname==='/jobs'),false);
console.log('PASS DOM double: real V12 modules, startup/reactivity, diagnostics/scenarios, exact 35/65 routing-plan export with 15% fallback and verified evidence/plan hashes, snapshot/link lock/unlock, governance/model edits, dimension-specific evidence coverage, no-winner template guard and JSON export. Chart rendering was stubbed; no browser-layout or external-inference claim.');

/* Behavioral smoke test with a deliberately small DOM double and mocked API.
   It verifies handlers/data flow, NOT browser layout. Run: node tests/ui-lab-dom.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';

const decode = s => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
class Element {
  constructor(tag='div') { this.tagName=tag.toUpperCase(); this.childNodes=[];this.dataset={};this.style={setProperty(name,value){this[name]=String(value)},getPropertyValue(name){return this[name]??''}};this.attrs={};this.listeners={};this.hidden=false;this.disabled=false;this._value=undefined;this.className='';this.classList={contains:c=>this.className.split(/\s+/).includes(c),add:(...c)=>this.className=[...new Set([...this.className.split(/\s+/),...c])].filter(Boolean).join(' '),remove:(...c)=>this.className=this.className.split(/\s+/).filter(x=>!c.includes(x)).join(' '),toggle:(c,v)=>{const yes=v===undefined?!this.classList.contains(c):v;yes?this.classList.add(c):this.classList.remove(c);return yes;}}; }
  after(...nodes){if(!this.parentNode)return;let i=this.parentNode.childNodes.indexOf(this)+1;for(const n of nodes){if(n.parentNode)n.remove();n.parentNode=this.parentNode;this.parentNode.childNodes.splice(i++,0,n);}}
  before(...nodes){if(!this.parentNode)return;let i=this.parentNode.childNodes.indexOf(this);for(const n of nodes){if(n.parentNode)n.remove();n.parentNode=this.parentNode;this.parentNode.childNodes.splice(i++,0,n);}}
  get options(){return this.children.filter(c=>c.tagName==='OPTION');}
  get valueAsNumber(){return this.value===''?NaN:Number(this.value);}
  scrollIntoView(){}
  get children(){return this.childNodes.filter(c=>c.tagName!=='#TEXT');}
  get textContent(){return this.tagName==='#TEXT'?this._text||'':this.childNodes.map(c=>c.textContent).join('');}
  set textContent(text){this.childNodes=[];if(this.tagName==='#TEXT')this._text=String(text??'');else if(text!==undefined&&text!==''){const n=new Element('#text');n._text=String(text??'');n.parentNode=this;this.childNodes=[n];}}
  append(...nodes){for(let child of nodes){if(typeof child==='string'){const n=new Element('#text');n._text=child;child=n;}if(child.parentNode)child.remove();child.parentNode=this;this.childNodes.push(child);}}
  prepend(...nodes){const incoming=[];for(let child of nodes){if(typeof child==='string'){const n=new Element('#text');n._text=child;child=n;}if(child.parentNode)child.remove();const earlier=incoming.indexOf(child);if(earlier>=0)incoming.splice(earlier,1);incoming.push(child);}for(const child of incoming)child.parentNode=this;this.childNodes.unshift(...incoming);}
  appendChild(child){this.append(child);return child;}
  replaceChildren(...nodes){this.childNodes.forEach(n=>n.parentNode=null);this.childNodes=[];if(this.tagName==='SELECT')this._value=undefined;this.append(...nodes);}
  remove(){if(this.parentNode){this.parentNode.childNodes=this.parentNode.childNodes.filter(n=>n!==this);this.parentNode=null;}}
  setAttribute(key,value){this.attrs[key]=String(value);if(key==='id')this.id=String(value);if(key==='class')this.className=String(value);if(key==='value')this._value=String(value);if(key==='selected')this.selected=true;if(key==='hidden')this.hidden=true;if(key==='disabled')this.disabled=true;if(key==='checked')this.checked=true;if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=String(value);}
  getAttribute(key){return this.attrs[key]??null;}
  get value(){if(this._value!==undefined)return this._value;if(this.tagName==='SELECT')return (this.children.find(c=>c.selected)||this.children[0])?.value||'';return '';}
  set value(v){this._value=String(v);}
  addEventListener(name,handler){(this.listeners[name]||=[]).push(handler);}
  dispatchEvent(event){event.target||=this;event.currentTarget=this;this['on'+event.type]?.(event);for(const handler of this.listeners[event.type]||[])handler(event);return true;}
  click(){if(this.disabled)return;const event={type:'click',target:this,currentTarget:this,preventDefault(){}};const promises=[this.onclick?.(event),...(this.listeners.click||[]).map(h=>h(event))];return Promise.all(promises);}
  focus(){document.activeElement=this;}
  matches(selector){if(selector.startsWith('.'))return this.classList.contains(selector.slice(1));if(selector.startsWith('#'))return this.id===selector.slice(1);const m=selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);if(m){let value=m[1].startsWith('data-')?this.dataset[m[1].slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]:this.getAttribute(m[1]);return m[2]===undefined?value!==undefined&&value!==null:value===m[2];}return this.tagName===selector.toUpperCase();}
  querySelectorAll(selector){const out=[];const walk=n=>{for(const c of n.children){if(c.matches(selector))out.push(c);walk(c);}};walk(this);return out;}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  set innerHTML(html){this.replaceChildren();const stack=[this];const voids=new Set(['INPUT','BR','HR','IMG','META','LINK','USE']);for(const token of html.match(/<!--[\s\S]*?-->|<\/?[^>]+>|[^<]+/g)||[]){if(token.startsWith('<!--'))continue;if(token.startsWith('</')){const tag=token.match(/^<\/(\w+)/)?.[1]?.toUpperCase();for(let i=stack.length-1;i>0;i--)if(stack[i].tagName===tag){stack.length=i;break;}continue;}if(token.startsWith('<')){const tag=token.match(/^<(\w+)/)?.[1];if(!tag)continue;const el=new Element(tag);const attrs=token.slice(tag.length+1).replace(/\/?\s*>$/,'');for(const attr of attrs.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))el.setAttribute(attr[1],decode(attr[2]??attr[3]??attr[4]??''));stack.at(-1).append(el);if(!voids.has(el.tagName)&&!token.endsWith('/>'))stack.push(el);}else stack.at(-1).append(decode(token));}}
}
class Option extends Element { constructor(text,value){super('option');this.textContent=text;this.value=value;} }
const root=new Element('body');for(const id of ['playground-view','evaluations-view']){const n=new Element('section');n.id=id;root.append(n);}
const docListeners={};
const document={addEventListener(name,fn){(docListeners[name]||=[]).push(fn);},dispatchEvent(e){for(const fn of docListeners[e.type]||[])fn(e);return true;},getElementById:id=>root.querySelector('#'+id),createElement:tag=>new Element(tag),createTextNode:text=>{const n=new Element('#text');n._text=String(text);return n;},querySelectorAll:s=>root.querySelectorAll(s)};
const $=id=>document.getElementById(id);
const models=[{id:'qa/one:free',name:'QA One',provider:'QA',executable:true,free_to_run:true},{id:'qa/two:free',name:'QA Two',provider:'QA',executable:true,free_to_run:true},{id:'qa/paid',name:'Paid listing',provider:'QA',executable:false,free_to_run:false}];
const datasets=[],requests=[];let custom=null;
const response=(value,status=200)=>({ok:status>=200&&status<300,status,json:async()=>value});
const fetch=async(url,options={})=>{const p=new URL(url).pathname,body=options.body?JSON.parse(options.body):undefined;requests.push({path:p,body});const result=custom&&await custom(p,body);if(result)return result;if(p==='/health')return response({key_configured:true});if(p==='/models')return response({models});if(p==='/datasets'&&!body)return response(datasets);if(p==='/datasets'&&body){const set={...body,id:'dataset-'+(datasets.length+1)};datasets.push(set);return response(set,201);}throw Error('Unmocked request: '+p);};
let timeoutId=0;const timeouts=new Map();
const localMemory=new Map();const localStorage={getItem:k=>localMemory.get(k)||null,setItem:(k,v)=>localMemory.set(k,String(v)),removeItem:k=>localMemory.delete(k)};
const context=vm.createContext({TextEncoder,crypto:webcrypto,structuredClone,localStorage,confirm:()=>true,document,window:{addEventListener(){},matchMedia(){return {matches:true}}},Option,fetch,console,URL,AbortController,Blob,Date,Event:class{constructor(type){this.type=type;}},CustomEvent:class{constructor(type,options={}){this.type=type;Object.assign(this,options);}},navigator:{clipboard:{writeText:async()=>{}}},setTimeout:(fn,ms)=>{const id=++timeoutId;if(ms<3000)timeouts.set(id,setTimeout(fn,1));return id;},clearTimeout:id=>{clearTimeout(timeouts.get(id));timeouts.delete(id);},setInterval:()=>++timeoutId,clearInterval(){}});

const stats=fs.readFileSync(new URL('../engine/statistical-design.js',import.meta.url),'utf8').replace(/^export /gm,'');
vm.runInContext(stats,context);
const research=fs.readFileSync(new URL('../assets/lab-research.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/m,'').replace(/^export /gm,'');
const names=[...research.matchAll(/^function (\w+)/gm)].map(m=>m[1]);
vm.runInContext('window.LabResearch=(()=>{'+research+';return {initResearchLab,normalizeImportedRun,latencyProfileFromProbe,evaluationEvidenceSummary};})();',context);
const source=fs.readFileSync(new URL('../lab.js',import.meta.url),'utf8').replace("import { initResearchLab, normalizeImportedRun, latencyProfileFromProbe, evaluationEvidenceSummary } from './assets/lab-research.js';","const {initResearchLab,normalizeImportedRun,latencyProfileFromProbe,evaluationEvidenceSummary}=window.LabResearch;").replace(/^export /gm,'');
vm.runInContext(source,context);
const lab=vm.runInContext('initLab({guestMode:true})',context);
const tick=()=>new Promise(r=>setTimeout(r,10));await tick();
assert.equal($('eval-save').disabled,false);$('eval-name').value='Guest exact set';$('eval-cases').querySelector('[data-case-field="prompt"]').value='2+2?';$('eval-cases').querySelector('[data-case-field="reference"]').value='4';$('eval-cases').querySelector('[data-case-field="grading"]').value='exact';await $('eval-save').click();assert.match($('eval-status').textContent,/v1 in this browser/);assert.equal($('eval-dataset').disabled,false);
await $('eval-edit-selected').click();$('eval-cases').querySelector('[data-case-field="prompt"]').value='2 plus 2?';await $('eval-save').click();assert.match($('eval-status').textContent,/v2 in this browser/);assert.equal(JSON.parse(localMemory.get('constraint.v12.local-datasets')).length,2);
await $('review-build').click();$('review-model-id').value='local/system';$('review-answer-cases').querySelector('textarea').value='4';await $('review-grade').click();assert.match($('bench-results').textContent,/100/);assert.match($('review-statistics').textContent,/Wilson/);assert.match($('review-run-header').textContent,/imported answers/);
await $('review-fixture').click();assert.match($('review-run-header').textContent,/Fictional review/);assert.match($('review-statistics').textContent,/Paired win-rate/);
for(const reviewer of ['One','Two']){for(const [value,score,label]of [['0:0','100','pass'],['1:0','0','fail']]){$('review-rater').value=reviewer;$('review-response').value=value;await $('review-response').onchange();$('review-score').value=score;$('review-label').value=label;await $('review-save-local').click();}}
assert.match($('review-agreement').textContent,/100%/);assert.match($('review-agreement').textContent,/Cohen/);
await lab.refreshCatalog();assert.equal(await lab.prepareBenchmark(models[0]),true);assert.equal($('eval-run').disabled,true);assert.match($('eval-model-names').textContent,/QA One/);assert.equal(requests.some(r=>r.path==='/jobs'),false);
console.log('PASS DOM double (not browser layout): guest dataset versions, local exact-answer grading, uncertainty matrix, paired reviewer agreement, exact-endpoint benchmark handoff, no inference.');
root.replaceChildren();for(const id of ['playground-view','evaluations-view']){const e=new Element('section');e.id=id;root.append(e);}
let savedRun,revision=0;const reviewRows=[],reviewPosts=[],keyPosts=[];
custom=(p,b)=>{
  if(p==='/account/provider-key'){if(b)keyPosts.push(b);return response({configured:!!keyPosts.length,storage_available:true,last_four:'test'});}
  if(p==='/account/spend')return response({known_cost_usd:.125,missing_cost_calls:1,alert:false});
  if(p==='/runs'&&b){savedRun=b.result;return response({id:'fixture-run',result:savedRun},201);}
  if(p==='/runs/fixture-run/reviews'){if(b){assert.equal(b.expected_revision,revision);reviewPosts.push(b);revision++;reviewRows.push({...b,rater_id:'account-fixture',revision});}return response({reviews:reviewRows,current_rater_id:'account-fixture',agreement:{pairs:[]},calibration:[]});}
  if(p==='/runs/fixture-run/statistics')return response({models:[{model:'fixture/candidate-a',n:6,mean:100,bootstrap_ci:{low:100,high:100},missing_cases:0}]});
  return null;
};
vm.runInContext('initLab({guestMode:false})',context);await tick();await $('lab-key-refresh').click();assert.match($('lab-spend-status').textContent,/\$0.13/);assert.match($('lab-spend-status').textContent,/unknown charges: 1/);
$('lab-provider-key').value='fixture-not-a-real-api-key';$('lab-spend-alert').value='1';await $('lab-key-save').click();assert.equal($('lab-provider-key').value,'');assert.equal(keyPosts.length,1);assert(![...localMemory.values()].some(v=>v.includes('fixture-not-a-real-api-key')));
await $('review-fixture').click();await $('review-run-header').querySelector('button').click();assert.match($('review-run-header').textContent,/fixture-run/);$('review-score').value='95';await $('review-save-server').click();assert.match($('review-save-status').textContent,/Private review saved/);$('review-score').value='96';await $('review-save-server').click();assert.deepEqual(reviewPosts.map(x=>x.expected_revision),[0,1]);assert.match($('review-agreement').textContent,/Server analysis/);
console.log('PASS DOM double: encrypted-key API uses no browser persistence and clears field; private human review revision handoff and server statistics. No real key or provider call.');
root.replaceChildren();for(const id of ['playground-view','evaluations-view']){const e=new Element('section');e.id=id;root.append(e);}
let finishGuest;
custom=(p,b)=>p==='/health'?response({guest_live_enabled:true,guest_live_limits:{max_models:2,max_tokens:512,max_prompt_chars:1500,per_network_daily_calls:3,global_daily_calls:10}}):p==='/guest/compare'?new Promise(resolve=>{finishGuest=()=>resolve(response({count:1,results:[{requested_model:b.model_ids[0],model:b.model_ids[0],success:true,answer:'4',latency_seconds:.5,input_tokens:6,output_tokens:1,cost:0}]}));}):null;
const guestLab=vm.runInContext('initLab({guestMode:true})',context);await tick();await guestLab.refreshCatalog();await guestLab.openWithModel(models[0]);assert.equal($('lab-run').disabled,false);assert.equal($('lab-evaluate').disabled,true);assert.equal($('lab-max-tokens').value,'300');$('lab-prompt').value='2+2?';const call=$('lab-run').click();await tick();assert.equal($('lab-progress').hidden,false);assert.match($('lab-phase').textContent,/Calling selected/);assert.equal($('lab-run').disabled,true);finishGuest();await call;assert.match($('lab-results-caption').textContent,/1 of 1 live guest responses/);assert.equal($('lab-progress').hidden,true);assert.equal(requests.filter(r=>r.path==='/guest/compare').length,1);assert.equal(requests.filter(r=>r.path==='/jobs').length,0);
$('lab-prompt').value='x'.repeat(1501);await $('lab-run').click();assert.match($('lab-status').textContent,/Guest trial limits/);assert.equal(requests.filter(r=>r.path==='/guest/compare').length,1);
console.log('PASS DOM double: opt-in guest trial honors health limits, uses bounded /guest/compare only, shows active progress, never enables judges/jobs, rejects overlong prompts locally. Provider response was mocked.');
const stagedGuest=await guestLab.prepareValidation({model:models[0],source:'decision',decisionId:'guest-fixture-decision',decisionSha256:'a'.repeat(64),dataset:{id:'guest-fixture-set',version:2,name:'Two real-output questions',cases:[{prompt:'2+2?',reference:'4',grading:'exact'},{prompt:'3+3?',reference:'6',grading:'exact'}]}});
assert.equal(stagedGuest.status,'local_ready');assert.equal($('review-answer-cases').children.length,2);assert.equal($('review-answer-cases').querySelector('textarea').value,'');assert.equal($('validation-guest').hidden,false);
const guestValidation=$('validation-guest').click();await tick();assert.equal($('lab-progress').hidden,false);finishGuest();await guestValidation;assert.match($('validation-status').textContent,/First case only: 1 of 2/);assert.match($('bench-results').textContent,/1 \/ 1 graded/);assert.equal(requests.filter(r=>r.path==='/guest/compare').length,2);assert.equal(requests.filter(r=>r.path==='/jobs').length,0);
console.log('PASS DOM double: a decision handoff keeps exact model/set identity; optional guest validation sends one actual first case, explicitly labels its subset, and never fabricates the unrun second answer.');

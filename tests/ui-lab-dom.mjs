/* Behavioral smoke test with a deliberately small DOM double and mocked API.
   It verifies handlers/data flow, NOT browser layout. Run: node tests/ui-lab-dom.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const decode = s => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
class Element {
  constructor(tag='div') { this.tagName=tag.toUpperCase(); this.childNodes=[];this.dataset={};this.style={setProperty(name,value){this[name]=String(value)},getPropertyValue(name){return this[name]??''}};this.attrs={};this.listeners={};this.hidden=false;this.disabled=false;this._value=undefined;this.className='';this.classList={contains:c=>this.className.split(/\s+/).includes(c),add:(...c)=>this.className=[...new Set([...this.className.split(/\s+/),...c])].filter(Boolean).join(' '),remove:(...c)=>this.className=this.className.split(/\s+/).filter(x=>!c.includes(x)).join(' '),toggle:(c,v)=>{const yes=v===undefined?!this.classList.contains(c):v;yes?this.classList.add(c):this.classList.remove(c);return yes;}}; }
  get children(){return this.childNodes.filter(c=>c.tagName!=='#TEXT');}
  get textContent(){return this.tagName==='#TEXT'?this._text||'':this.childNodes.map(c=>c.textContent).join('');}
  set textContent(text){this.childNodes=[];if(this.tagName==='#TEXT')this._text=String(text??'');else if(text!==undefined&&text!==''){const n=new Element('#text');n._text=String(text??'');n.parentNode=this;this.childNodes=[n];}}
  append(...nodes){for(let child of nodes){if(typeof child==='string'){const n=new Element('#text');n._text=child;child=n;}if(child.parentNode)child.remove();child.parentNode=this;this.childNodes.push(child);}}
  appendChild(child){this.append(child);return child;}
  replaceChildren(...nodes){this.childNodes.forEach(n=>n.parentNode=null);this.childNodes=[];if(this.tagName==='SELECT')this._value=undefined;this.append(...nodes);}
  remove(){if(this.parentNode){this.parentNode.childNodes=this.parentNode.childNodes.filter(n=>n!==this);this.parentNode=null;}}
  setAttribute(key,value){this.attrs[key]=String(value);if(key==='id')this.id=String(value);if(key==='class')this.className=String(value);if(key==='value')this._value=String(value);if(key==='selected')this.selected=true;if(key==='hidden')this.hidden=true;if(key==='disabled')this.disabled=true;if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=String(value);}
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
const document={getElementById:id=>root.querySelector('#'+id),createElement:tag=>new Element(tag),createTextNode:text=>{const n=new Element('#text');n._text=String(text);return n;},querySelectorAll:s=>root.querySelectorAll(s)};
const $=id=>document.getElementById(id);
const models=[{id:'qa/one:free',name:'QA One',provider:'QA',executable:true,free_to_run:true},{id:'qa/two:free',name:'QA Two',provider:'QA',executable:true,free_to_run:true},{id:'qa/paid',name:'Paid listing',provider:'QA',executable:false,free_to_run:false}];
const datasets=[],requests=[];let custom=null;
const response=(value,status=200)=>({ok:status>=200&&status<300,status,json:async()=>value});
const fetch=async(url,options={})=>{const p=new URL(url).pathname,body=options.body?JSON.parse(options.body):undefined;requests.push({path:p,body});const result=custom&&await custom(p,body);if(result)return result;if(p==='/health')return response({key_configured:true});if(p==='/models')return response({models});if(p==='/datasets'&&!body)return response(datasets);if(p==='/datasets'&&body){const set={...body,id:'dataset-'+(datasets.length+1)};datasets.push(set);return response(set,201);}throw Error('Unmocked request: '+p);};
let timeoutId=0;const timeouts=new Map();
const context=vm.createContext({document,window:{addEventListener(){}},Option,fetch,console,URL,AbortController,Blob,Date,Event:class{constructor(type){this.type=type;}},navigator:{clipboard:{writeText:async()=>{}}},setTimeout:(fn,ms)=>{const id=++timeoutId;if(ms<3000)timeouts.set(id,setTimeout(fn,1));return id;},clearTimeout:id=>{clearTimeout(timeouts.get(id));timeouts.delete(id);},setInterval:()=>++timeoutId,clearInterval(){}});
const source=fs.readFileSync(new URL('../lab.js',import.meta.url),'utf8').replace(/export function /g,'function ');
vm.runInContext(source,context);
context.evidence={budget:100,min_quality:80,max_latency:5,required_context:32000,requires_open_weights:false,candidates:[{id:'demo/atlas',name:'Atlas',demo:true,cost:45,quality:92,latency:4.1,context:128000,open_weights:false}]};
const lab=vm.runInContext('initLab({getEvidence:()=>evidence,getComparisonModels:()=>[]})',context);
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
await tick();
assert.equal($('eval-dataset').disabled,true);assert.match($('eval-dataset').textContent,/No saved datasets/);assert.equal($('eval-run').disabled,true);
$('eval-json').value='What is the capital of France?';await $('eval-import').click();assert.match($('eval-import-status').textContent,/Question fields/);assert(!$('eval-import-status').textContent.includes('Unexpected token'));
await $('eval-example').click();assert.equal($('eval-cases').children.length,2);await $('eval-save').click();assert.equal($('eval-dataset').value,'dataset-1');assert.equal($('eval-dataset').disabled,false);
assert.match($('lab-results').textContent,/Your first experiment/);await $('lab-results').querySelector('button').click();assert.match($('lab-prompt').value,/Python function/);assert.match($('lab-models').textContent,/Find your first live model/);
let completeCatalog;
custom=p=>p==='/models'?new Promise(resolve=>{completeCatalog=()=>resolve(response({detail:{message:'Catalog temporarily unavailable'}},502));}):null;
const auto=lab.enterPlayground(), concurrent=lab.refreshCatalog();assert.equal(auto,concurrent,'concurrent discovery shares one request');assert.match($('lab-models').textContent,/Discovering free endpoints/);assert.equal($('lab-load').disabled,true);await tick();completeCatalog();await auto;assert.match($('lab-models').textContent,/Could not load free models/);assert.match($('lab-load').textContent,/Retry/);const failedRequests=requests.filter(r=>r.path==='/models').length;await lab.enterPlayground();assert.equal(requests.filter(r=>r.path==='/models').length,failedRequests,'re-entering after failure does not loop requests');
custom=null;await $('lab-load').click();assert.equal($('lab-models').querySelectorAll('input').length,2);const catalogRequests=requests.filter(r=>r.path==='/models').length;await lab.enterPlayground();assert.equal(requests.filter(r=>r.path==='/models').length,catalogRequests,'returning to Playground reuses listing');assert.equal(requests.some(r=>r.path==='/jobs'),false,'catalog never invokes a model');console.log('PASS (DOM double): V11.5 auto-discovery, loading feedback, single-flight fetch, retry, and no inference.');assert(!$('lab-models').textContent.includes('Paid listing'));
await lab.openWithModel({id:'demo/atlas',name:'Atlas',demo:true});assert.match($('lab-status').textContent,/illustrative calculator model/);assert.equal($('lab-run').disabled,true);
await lab.openWithModel(models[0]);assert.match($('lab-run').textContent,/Run prompt/);assert.equal($('eval-run').disabled,false);
$('lab-prompt').value='Explain DNS.';
const answer={requested_model:'qa/one:free',model:'provider/resolved',success:true,answer:'## Answer\n\nDNS **maps names** to addresses.\n\n```js\nconst value = "<script>alert(1)</script>";\n```',latency_seconds:1.2,input_tokens:8,output_tokens:30,cost:0};
let finish;
custom=(p)=>p==='/jobs'?response({id:'run1',status:'running',phase:'Generating',completed_calls:0,total_calls:1,results:[]},202):p==='/jobs/run1'?new Promise(resolve=>{finish=()=>resolve(response({id:'run1',status:'completed',completed_calls:1,total_calls:1,results:[answer],result:{results:[answer],run_status:'completed'}}));}):null;
const running=$('lab-run').click();await tick();assert.equal($('lab-progress').hidden,false);assert.match($('lab-results').textContent,/Waiting for/);assert.equal($('lab-run').disabled,true);assert.equal(lab.hasActiveJob(),true);finish();await running;
assert.equal($('lab-progress').hidden,true);assert.equal(lab.hasActiveJob(),false);assert.match($('lab-results').textContent,/Resolved model: provider\/resolved/);assert.equal($('lab-results').querySelectorAll('script').length,0);assert.equal($('lab-results').querySelectorAll('pre').length,1);assert.match($('lab-results-caption').textContent,/1 answer ready/);
await lab.openWithModel(models[1]);assert.match($('lab-run').textContent,/Compare answers/);
const failed={requested_model:'qa/two:free',model:'qa/two:free',success:false,error_details:{code:'rate_limited',message:'Provider rate limit reached.',hint:'Wait before retrying.',retry_after:15}};
custom=p=>p==='/jobs'?response({id:'run2',status:'completed',completed_calls:2,total_calls:2,results:[answer,failed],result:{results:[answer,failed],run_status:'partial'}},202):null;
await $('lab-run').click();assert.equal($('lab-results').children.length,2);assert.match($('lab-results').textContent,/Wait before retrying/);assert.match($('lab-results-caption').textContent,/1 failed/);
custom=p=>p==='/jobs'?response({detail:{code:'api_key_missing',message:'API key missing',hint:'Add your key to backend/.env.'}},503):null;
await $('decision-ai').click();assert.match($('decision-results').textContent,/Atlas fits/);assert.match($('decision-results').textContent,/AI interpretation unavailable/);assert.match($('decision-status').textContent,/Add your key/);assert.equal($('decision-progress').hidden,true);
await $('decision-route').click();assert.match($('decision-results').textContent,/No live traffic is routed/);assert.match($('decision-results').textContent,/Add two distinct/);
custom=p=>p==='/jobs'?response({id:'bench1',status:'completed',total_calls:8,completed_calls:8,result:{run_status:'failed',rankings:[],summary:[],cases:[]}},202):null;
await $('eval-run').click();assert.match($('bench-status').textContent,/no complete results succeeded/);assert.equal($('bench-status').classList.contains('success'),false);
console.log('PASS (DOM double): labeled empty datasets, friendly JSON errors, golden set saving, free endpoint filtering, fictional-model refusal, one-vs-many labels, real progress visibility, safe Markdown/code, actual provider identity, partial errors, deterministic shortlist retention when AI fails, routing empty state, all-failed benchmark status.');
console.log('No external model calls were made. This does not verify browser layout.');

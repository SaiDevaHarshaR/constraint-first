/* Real production modules in a minimal DOM double. No browser layout or live API claim. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {webcrypto} from 'node:crypto';
import {performance} from 'node:perf_hooks';
export async function createRootHarness({guestMode=true,accountId='',fetchOverride=null,initialStorage=[]}={}){
const rootDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const helper=fs.readFileSync(new URL('./lab-v12-dom.mjs',import.meta.url),'utf8');
const context=vm.createContext({console,URL,Blob,TextEncoder,TextDecoder,AbortController,crypto:webcrypto,performance,CompressionStream,DecompressionStream,atob,btoa,queueMicrotask});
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
Object.defineProperty(Element.prototype,'isConnected',{get(){let n=this;while(n.parentNode)n=n.parentNode;return n.tagName==='ROOT';}});
Element.prototype.dispatchEvent=function(event){event.target||=this;event.currentTarget=this;this['on'+event.type]?.(event);for(const handler of this.listeners[event.type]||[])handler(event);if(event.bubbles&&!event.cancelBubble)this.parentNode?.dispatchEvent(event);return !event.defaultPrevented;};
const structuredClone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
`,context);
const container=vm.runInContext("new Element('root')",context);
container.innerHTML=fs.readFileSync(path.join(rootDir,'index.html'),'utf8');
const html=container.querySelector('html'),body=container.querySelector('body');
const setup=e=>{e.checked??=false;return e;};
const visit=e=>{setup(e);e.children.forEach(visit);};visit(container);
const createElement=tag=>setup(vm.runInContext('new Element('+JSON.stringify(tag)+')',context));
const documentListeners={};
const document={documentElement:html,body,activeElement:null,getElementById:id=>container.querySelector('#'+id),querySelector:s=>container.querySelector(s),querySelectorAll:s=>container.querySelectorAll(s),createElement,createElementNS:(_,tag)=>createElement(tag),createTextNode:text=>{const e=createElement('#text');e._text=String(text);return e;},addEventListener(name,fn){(documentListeners[name]||=[]).push(fn);},dispatchEvent(event){for(const fn of documentListeners[event.type]||[])fn(event);return true;}};
if(guestMode){const guestMeta=createElement('meta');guestMeta.setAttribute('name','workspace-mode');guestMeta.content='guest';container.querySelector('head').append(guestMeta);}
if(accountId){const accountMeta=createElement('meta');accountMeta.setAttribute('name','workspace-id');accountMeta.content=accountId;container.querySelector('head').append(accountMeta);}
const window={innerHeight:1000,innerWidth:1440,listeners:{},scrollTo(){},open(){},print(){},prompt(){return null;},addEventListener(n,fn){(this.listeners[n]||=[]).push(fn);},dispatchEvent(e){for(const fn of this.listeners[e.type]||[])fn(e);}};
const storage=new Map(initialStorage),sessions=new Map(),blobs=[],chartUpdates=[],requests=[],clipboard=[];
const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},sessionStorage={getItem:k=>sessions.get(k)??null,setItem:(k,v)=>sessions.set(k,String(v)),removeItem:k=>sessions.delete(k)};
let tid=0;const timers=new Map();
const timeout=(fn,ms)=>{const id=++tid;if(ms<=1000)timers.set(id,setTimeout(fn,1));return id;};
const location={href:'http://localhost:8000/',hash:'',port:'8000',origin:'http://localhost:8000'};
const fetch=async(url,options={})=>{const pathname=new URL(url,location.href).pathname;const parsedBody=options.body?JSON.parse(options.body):undefined;requests.push({pathname,search:new URL(url,location.href).search,body:parsedBody});const response=(x,status=200)=>({ok:status>=200&&status<300,status,json:async()=>x});if(fetchOverride){const override=await fetchOverride({url,pathname,body:parsedBody,options,response});if(override)return override;}
  if(pathname==='/health')return response({version:'13.0',account_mode:'multi',guest:guestMode,key_configured:false});
  if(pathname==='/models')return response({count:1,stale:false,fetched_at:'2026-12-12T00:00:00Z',models:[{id:'fixture/catalog:free',name:'Catalog test fixture',provider:'Test',context_window:128000,input_price_per_million:0,output_price_per_million:0,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:null,demo:false,free_to_run:true,executable:true}]});
  throw Error('Unmocked request '+pathname);
};
Object.assign(context,{document,window,localStorage,sessionStorage,location,fetch,navigator:{clipboard:{writeText:async t=>clipboard.push(t)}},history:{replaceState:(_s,_t,href)=>{location.hash=href?.startsWith('#')?href:'';location.href=location.origin+'/'+location.hash;}},confirm:()=>true,Node:vm.runInContext('Element',context),Option:vm.runInContext('Option',context),matchMedia:()=>({matches:false,addEventListener(){}}),CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},Event:class{constructor(type,options={}){this.type=type;Object.assign(this,options);}preventDefault(){this.defaultPrevented=true;}stopPropagation(){this.cancelBubble=true;}},requestAnimationFrame:fn=>{fn(0);return 1;},cancelAnimationFrame(){},setTimeout:timeout,clearTimeout:id=>{clearTimeout(timers.get(id));timers.delete(id);},setInterval:()=>++tid,clearInterval(){}});
window.matchMedia=context.matchMedia;
context.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture-'+blobs.length;}static revokeObjectURL(){}};
const moduleCache=new Map();context.__modules={};
function loadModule(file){
  const name=path.relative(rootDir,file).replaceAll(path.sep,'/');if(moduleCache.has(name))return name;
  let code=fs.readFileSync(file,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(file).href));moduleCache.set(name,true);
  code=code.replace(/^import\s+(\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"];?\s*$/gm,(_,bindings,relative)=>{const dep=loadModule(path.resolve(path.dirname(file),relative.split('?')[0]));return `const ${bindings.replace(/\b([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)/g,'$1: $2')}=__modules[${JSON.stringify(dep)}];`;});
  const forwarded=[];
  code=code.replace(/^export\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm,(_,bindings,relative)=>{const dep=loadModule(path.resolve(path.dirname(file),relative.split('?')[0]));for(const binding of bindings.split(',').map(x=>x.trim()).filter(Boolean)){const parts=binding.split(/\s+as\s+/);forwarded.push(`${parts[1]||parts[0]}:__modules[${JSON.stringify(dep)}][${JSON.stringify(parts[0])}]`);}return '';});
  const exports=[...code.matchAll(/^export (?:async )?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);code=code.replace(/^export /gm,'');
  if(name==='charts.js'){exports.splice(exports.indexOf('TradeoffChart'),1);code+='\nclass ChartStub{constructor(host,options){this.host=host;this.options=options;}update(data){__chartUpdates.push({...__chartUpdates.at(-1),...data});}}\nconst TradeoffChartStub=ChartStub;';}
  const members=[...exports,...forwarded].join(',')+(name==='charts.js'?',TradeoffChart:TradeoffChartStub':'');
  vm.runInContext(`__modules[${JSON.stringify(name)}]=(()=>{\n${code}\nreturn {${members}};})();`,context,{filename:name});return name;
}
context.__chartUpdates=chartUpdates;
loadModule(path.join(rootDir,'app.js'));
const $=id=>document.getElementById(id),tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const byText=(host,text)=>host.querySelectorAll('button').find(b=>b.textContent===text);
const input=(id,value)=>{const e=$(id);if(value!==undefined)e.value=value;e.dispatchEvent({type:'input',bubbles:true,target:e});};
const change=(id,value)=>{const e=$(id);if(value!==undefined)e.value=value;e.dispatchEvent({type:'change',bubbles:true,target:e});};
await tick();return {context,container,document,window,$,tick,byText,input,change,blobs,chartUpdates,requests,clipboard,storage,cleanup(){for(const timer of timers.values())clearTimeout(timer);timers.clear();}};
}

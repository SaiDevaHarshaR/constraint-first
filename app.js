import {scoreInterval} from './engine/score-uncertainty.js';
import {candidateReadiness,discoveryAssessment} from './engine/discovery-readiness.js';
import {mountDecisionLoop} from './assets/decision-loop.js';
import {exportAuditPackage} from './assets/audit-package.js';
import {mountPlatformUI} from './assets/platform-ui.js';
import { runCalculator, validateModel, DEFAULT_WEIGHTS, COST_DEFAULTS, REALISM_DEFAULTS, rowQuality, modelQuality, sensitivityCosts, calculateCost, validateWeights } from './engine/index.js';
import { empiricalLatencyStatus } from './engine/latency.js';
import { EngineClient } from './engine/client.js';
import {DEFAULT_METHOD} from './engine/decision-science.js';
import { mountScienceUI } from './assets/science-ui.js';
import { mountWorkbench } from './assets/workbench.js';
import { mountTrustAudit } from './assets/trust-audit-ui.js';
import { mountEvaluationImport } from './assets/evaluation-import-ui.js';
import { mountOperationsUI } from './assets/operations-ui.js';
import { mountAssuranceUI } from './assets/assurance-ui.js';
import { publisherMatch } from './data/publisher-evidence.js';
import { benchmarkGradingMethod } from './assets/benchmark-provenance.js';
import { evaluationEvidenceSummary } from './assets/lab-research.js';
import { createCalculator } from './engine/insights.js';
import { createDecision, verifyDecision, decodeDecision, snapshotModel } from './assets/decision-artifact.js';
import { mountResearchUI } from './assets/research-ui.js';
import { mountReviewUI } from './assets/review-ui.js';
import { SAMPLE_MODELS, DEFAULT_CONSTRAINTS, DEFAULT_WORKLOAD } from './data/models.js';
import { PRIORITY_KEYS, normalizePriorities, isModifiedDemo, relaxationOptions } from './engine/ui-state.js?v=15.0';
import { TradeoffChart, constraintIssues } from './charts.js?v=15.0';
import { mountOnboarding } from './assets/onboarding.js?v=15.0';
import { initLab } from './lab.js?v=15.0';

const $ = id => document.getElementById(id);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const node = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = String(text); if (className) element.className = className; return element; };
const icon = (name, small = false) => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'icon' + (small ? ' small' : '')); svg.setAttribute('aria-hidden', 'true'); const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-' + name); svg.append(use); return svg; };
const button = (label, action, cls = 'text-button') => { const b = node('button', label, cls); b.type = 'button'; b.addEventListener('click', action); return b; };
const number = value => finite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'Unknown';
const money = value => finite(value) ? '$' + value.toLocaleString('en-US', { maximumFractionDigits: value > 0 && value < .01 ? 6 : 2 }) : 'Unknown';
const seconds = value => finite(value) ? number(value) + 's' : 'Unknown';
const compact = value => finite(value) ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value) : '—';
const WEIGHTS = { balanced: DEFAULT_WEIGHTS, quality: { quality: .75, cost: .15, latency: .1 }, cost: { quality: .15, cost: .75, latency: .1 }, latency: { quality: .15, cost: .1, latency: .75 } };
const MODEL_FIELDS = { input_price_per_million: 'input price', output_price_per_million: 'output price', quality_score: 'quality score', ttft_ms: 'first-token time', output_tokens_per_second: 'generation speed', context_window: 'context capacity', open_weights: 'open-weights status', monthlyCost: 'monthly cost', estimatedLatency: 'response time', quality_scale: 'comparable evaluation scale', published_protocol_unverified:'verified endpoint evaluation protocol' };
const VIEWS = { decisions: ['Decision records', 'Evidence, reviews and observed changes.'], select: ['Model selection', 'Choose AI models that fit your workload.'], compare: ['Compare models', 'Evidence, side by side.'], playground: ['Model playground', 'One task. Real responses.'], evaluations: ['Evaluations', 'Build evidence for your workload.'] };
const guestMode = document.querySelector('meta[name="workspace-mode"]')?.content === 'guest';
const accountId = document.querySelector('meta[name="workspace-id"]')?.content || '';
const STORAGE = accountId ? 'constraint.account.'+accountId : 'constraint.workspace.v9';
const saved = readStorage(STORAGE);
let models = Array.isArray(saved?.models) && saved.models.length <= 5000 && saved.models.every(m => !validateModel(m, { allowUnknown: true }).length) && new Set(saved.models.map(m => m.id)).size === saved.models.length ? saved.models : [];
let demoOptIn = saved?.demoOptIn === true;
let discoveryInitialized=saved?.discoveryInitialized===true||models.length>0;
let publishedIdentities=new Map();
if (!demoOptIn) models = models.filter(m=>!m.demo || isModifiedDemo(m,SAMPLE_MODELS));
let shortlist = new Set(Array.isArray(saved?.shortlist) ? saved.shortlist.filter(id=>models.some(m=>m.id===id)) : []);
let qualityHistory=Array.isArray(saved?.qualityHistory)?saved.qualityHistory.slice(-150):[];
let candidatePage=0, scenarioRecords=Array.isArray(saved?.scenarioRecords)?saved.scenarioRecords.slice(0,12):[];
let sharedLocked=false, sharedArtifact=null, lockedAnalysis=null, trustAuditTools=null, evaluationImportTools=null, lastCatalogMeta={}, researchTools=null, reviewTools=null, workbenchTools=null, operationsTools=null, assuranceTools=null, scienceTools=null, decisionLoopTools=null, brushIds=null, engineDiagnostics=null;
const asyncCalculator=new EngineClient();let analysisRevision=0,decisionImportRevision=0,workspaceSaveTimer=null,catalogVisible=75,catalogSignature='';
const cachedCalculator=createCalculator();
const ASSUMPTIONS={...COST_DEFAULTS,...REALISM_DEFAULTS};
const activeModels=()=>models.some(m=>!m.demo)?models.filter(m=>!m.demo):models;
let comparison = new Set(Array.isArray(saved?.comparison) ? saved.comparison.filter(id => models.some(m => m.id === id)).slice(0, 6) : models.slice(0, 2).map(m => m.id));
let selectedId = models.some(m => m.id === saved?.selectedId) ? saved.selectedId : null;
let constraints = { ...DEFAULT_CONSTRAINTS }, workload = { ...DEFAULT_WORKLOAD }, weights = DEFAULT_WEIGHTS;
let analysis = null, currentView = 'select', chartMode = 'cost-quality', catalog = [], catalogFilter = 'workspace', toastTimer, lab;
let apiBase = location.port === '5500' || !location.origin || location.origin === 'null' ? (readTextStorage('constraint.api.v9') || 'http://localhost:8000') : location.origin;
let restoring = false, inspectionActive = false, lastInputSignature = null;
const SUPPORT_WORKLOAD = {inputTokens:15000000,outputTokens:5000000,avgResponseTokens:100,requests:50000};
let exampleApplied = saved?.exampleApplied === true || saved?.scenario === "support50k";
let exampleExpanded = !exampleApplied;

const PRICE_KEYS=['input_price_per_million','output_price_per_million','cached_read_price_per_million','cached_write_price_per_million','batch_input_price_per_million','batch_output_price_per_million','request_price_usd'];
const QUALITY_FIELDS={scale:'model-quality-scale',source:'model-quality-source',method:'model-quality-method',date:'model-quality-date',n:'model-quality-n',ci_low:'model-ci-low',ci_high:'model-ci-high',ci_method:'model-ci-method',confidence_level:'model-quality-confidence',model_id:'model-quality-endpoint'};
const QUALITY_KINDS={user_estimate:'User estimate (unverified)',public_benchmark:'Public benchmark (user-supplied)',golden_set:'Golden set (mixed/judge)',exact_match:'Golden set (exact match)',human:'Human grade (user-supplied)'};
function qualityDescription(m) {
  if(m.demo)return 'Invented for arithmetic practice. No benchmark, measurement date, sample size or confidence interval exists.';
  const q=modelQuality(m,constraints), e=q.evidence||{};
  if(!finite(q.score))return 'Unknown '+q.dimension+' quality. Supply comparable evidence.';
  return [QUALITY_KINDS[e.kind]||'User estimate (unverified)',e.scale||'Scale not supplied',e.metric?'Original metric: '+e.metric:'',e.source||'Source not supplied',e.method||'Method not supplied',e.date||'Measurement date not supplied',e.published_at?'Published '+e.published_at:'',e.checked_at?'Source checked '+e.checked_at:'',finite(e.n)?`n=${e.n}`:'Sample size unknown',finite(e.ci_low)&&finite(e.ci_high)?`Interval ${number(e.ci_low)}–${number(e.ci_high)} (${e.ci_method||'method unknown'})`:'Interval not reported'].join(' · ');
}
function latencyDescription(m){
  if(m.demo)return 'Invented TTFT and decode speed for arithmetic practice; not measured latency.';
  if(m.latency_mode==='empirical_distribution'){const result=empiricalLatencyStatus(m,workload.avgResponseTokens,workload);return result.reason;}
  const e=m.latency_evidence||{},observed=m.latency_mode==='observed_workload';
  return [e.source||m.latency_source||'Source not supplied',e.date||'Date unknown',e.conditions||'Load/prompt/network conditions unknown',observed?`Observed mean ${seconds(e.mean_response_seconds)} · n=${e.n??'unknown'} · valid only for the recorded workload; no extrapolation`:'TTFT + average response tokens ÷ decode speed + declared additional overhead'].join(' · ');
}
function priceDescription(m){
  if(m.demo)return 'Invented USD example prices; no provider or market observation.';
  const e=m.pricing_evidence||{},parts=[m.pricing_override?`User price override ${m.pricing_override_at||'(date unknown)'}`:m.pricing_source||m.source_note||'User-supplied prices; unverified',`Observed ${m.observed_at||e.observed_at||'date unknown'}`,m.pricing_scope||'Route / pricing tier not specified',m.pricing_region||e.region||'Region not specified','Calculator amounts in USD'];
  if(e.currency&&e.currency!=='USD')parts.push(`Converted from ${e.currency} at ${e.usd_per_currency} USD per unit`,e.fx_source||'FX source unknown',e.fx_date||'FX date unknown');
  return parts.join(' · ');
}
function evidenceCard(m){
  const relevant=modelQuality(m,constraints);const wrap=node('details',undefined,'research-details evidence-card');wrap.open=true;wrap.append(node('summary','Evidence · '+(m.demo?'fictional example':finite(relevant.score)?(relevant.evidence?.kind==='exact_match'?'exact-match measurement':relevant.evidence?.kind==='golden_set'?'golden-set evaluation':relevant.evidence?.kind==='public_benchmark'?'supplied benchmark':relevant.evidence?.kind==='human'?'human grade':'unverified estimate'):'quality unknown')));
  const records=qualityHistory.filter(r=>r.id===m.id).slice(-5).reverse();
  for(const [label,value] of [['Quality',qualityDescription(m)],['Price',priceDescription(m)],['Latency',latencyDescription(m)]]) {const el=node('div');el.append(node('strong',label),node('p',value,'field-hint'));wrap.append(el);}
  if(!m.demo){wrap.append(button('Observed price & card history',()=>showModelHistory(m),'text-button'));const source=m.pricing_source_url||(m.pricing_source==='OpenRouter public model API'?'https://openrouter.ai/api/v1/models':null);if(source){try{const url=new URL(source);if(['https:','http:'].includes(url.protocol)){const a=node('a','View pricing source ↗');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';wrap.append(a);}}catch{}}}
  if(records.length){const h=node('div');h.append(node('strong','Local quality history'));for(const r of records)h.append(node('p',`${r.date}: ${number(r.before)} → ${number(r.after)} (${r.scale||'scale unspecified'})`,'field-hint'));wrap.append(h);}if(m.pricing_region)wrap.append(node('p','Pricing region: '+m.pricing_region,'field-hint'));if(m.model_version||m.catalog_version)wrap.append(node('p','Card version: '+(m.model_version||m.catalog_version),'field-hint'));if(m.provider_record_sha256||m.content_sha256)wrap.append(node('code',m.provider_record_sha256||m.content_sha256,'snapshot-hash'));if(m.governance){const g=node('details',undefined,'research-details');g.append(node('summary','Governance evidence'));for(const [k,v]of Object.entries(m.governance))g.append(node('p',k.replaceAll('_',' ')+': '+(v||'Unknown'),'field-hint'));wrap.append(g);}wrap.append(button('Attach or inspect evidence',()=>workbenchTools?.openEvidence(m),'text-button'));return wrap;
}
function decisionActions(row){const wrap=node('div',undefined,'research-actions decision-next');const id=row.model.id;
  wrap.append(button(shortlist.has(id)?'Remove from shortlist':'Add to shortlist',()=>{toggleShortlist(id);},'button secondary compact'),button('Freeze & export reproduction ZIP',()=>freezeAudit(),'text-button'),button('Export decision memo',exportMemo,'text-button'),button('Share full decision',shareScenario,'text-button'));
  wrap.append(button('Save decision snapshot',()=>reviewTools?.capture(),'text-button'));if(!row.model.demo)wrap.append(button('Validate on selected golden set',()=>validateCandidate(row.model),'button secondary compact'));if(researchTools)wrap.append(researchTools.scoreCard(row));
  return wrap;
}
function snapshot(){return {constraints:{...constraints},workload:{...workload},weights:{...weights},priorityValues:readPriorityValues()};}
function exportMemo(){return reviewTools?.memo();}
function shareScenario(){return reviewTools?.share();}
function setSharedLocked(locked){
  sharedLocked=locked;for(const e of $('calculator-form').querySelectorAll('input,select,button'))e.disabled=locked;
  for(const id of ['scenario','welcome-example','scenario-load','restore-demos','remove-demos','add-model','compare-add-model','catalog-import-matches','catalog-import-json'])$(id).disabled=locked;
  document.querySelectorAll('.relaxation-option button').forEach(b=>b.disabled=locked);const banner=$('shared-scenario-banner');if(banner)banner.hidden=!locked;
  if(!locked){sharedArtifact=null;lockedAnalysis=null;workbenchTools?.writeExtras(constraints,workload);scienceTools?.writeMethod(constraints.decisionMethod);}
}
function researchState(){return {models:activeModels(),constraints,workload,weights,analysis,selectedId,priorities:readPriorityValues(),catalog:lastCatalogMeta,sharedLocked,lockedArtifact:sharedLocked?sharedArtifact:null,guestMode,accountId,diagnostics:engineDiagnostics,shortlist:[...shortlist]};}
function patchEvidence(model){if(sharedLocked){toast('Unlock the snapshot to attach new evidence.');return false;}const errors=validateModel(model,{allowUnknown:true});if(errors.length){toast(errors.join(' '));return false;}const i=models.findIndex(m=>m.id===model.id);if(i<0){if(models.length>=5000){toast('Workspace limit reached.');return false;}models.push(model);}else models[i]=model;selectedId=model.id;inspectionActive=true;analyze();return true;}
async function validateCandidate(model,context={}){if(!model||model.demo){toast('Choose a fixed real model before validation.');navigate('compare');return;}navigate('evaluations');await lab?.prepareValidation({model,evidence:snapshotModel(model),source:context.source||'select',start:false,...context});}
function applyPublicCohort(updates,c,validationIds=[]){if(sharedLocked)return false;const byId=new Map(models.map(m=>[m.id,m]));for(const m of updates){if(m.demo||validateModel(m,{allowUnknown:true}).length)return false;byId.set(m.id,m);}if(byId.size>5000)return toast('Workspace limit reached.');models=[...byId.values()];shortlist=new Set([...shortlist].filter(id=>byId.has(id)&&!byId.get(id).demo));if(!shortlist.size){for(const id of (validationIds.length?validationIds:updates.map(m=>m.id)).slice(0,6))if(byId.has(id))shortlist.add(id);}else if(validationIds.length===1&&shortlist.size<6&&byId.has(validationIds[0]))shortlist.add(validationIds[0]);selectedId=updates[0]?.id||selectedId;writeInputs(c,workload);$('scenario').value='custom';analyze();return true;}
async function freezeAudit(envelope){try{if(!envelope&&!analysis?.success)throw Error('Wait for valid calculation results.');const locked=envelope||await reviewTools.build();await exportAuditPackage(locked,download);toast('Reproduction package downloaded. Verify it locally with Node.');}catch(e){toast(e.message||'Audit export failed.');}}
function toggleShortlist(id){if(shortlist.has(id))shortlist.delete(id);else{if(shortlist.size>=6)return toast('Keep up to six models in this validation shortlist.');shortlist.add(id);}saveWorkspace();renderCandidates();renderRecommendation();assuranceTools?.render();decisionLoopTools?.render();}
async function validateShortlist(candidates,context={}){const selected=Array.isArray(candidates)?candidates:activeModels().filter(m=>shortlist.has(m.id)&&!m.demo);if(!selected.length)return toast('Shortlist at least one real model first.');if(selected.length>6)return toast('Validate up to six fixed models together.');if(selected.length===1)return validateCandidate(selected[0],context);navigate('evaluations');await lab?.prepareShortlistValidation({models:selected,evidence:selected.map(model=>snapshotModel(model)),source:context.source||'shortlist',start:false,...context});}


async function importDecision(envelope,revision=++decisionImportRevision){
  const verified=await verifyDecision(envelope);if(revision!==decisionImportRevision)return;const s=verified.snapshot;
  sharedLocked=false;sharedArtifact={snapshot:s,sha256:verified.sha256};lockedAnalysis=verified.analysis;models=s.models.map(m=>JSON.parse(JSON.stringify(m)));demoOptIn=models.some(m=>m.demo);shortlist=new Set();comparison=new Set();inspectionActive=false;lastCatalogMeta=s.catalog||{};
  assuranceTools?.writePolicy(s.inputs.constraints.evidencePolicy,{reset:true});writeInputs(s.inputs.constraints,s.inputs.workload);writePriorityValues(s.inputs.priorities||Object.fromEntries(Object.entries(s.inputs.weights).map(([k,v])=>[k,v*100])));$('ranking-mode').value='custom';$('scenario').value='custom';
  setSharedLocked(true);analyze();navigate('select');const banner=$('shared-scenario-banner');if(banner)banner.firstChild.textContent='Locked decision · exact evidence · '+envelope.sha256.slice(0,12)+' · engine '+s.engine_version;
  toast('Snapshot hash and results verified. Live refresh cannot change this decision.');
}
async function readShared(){
  if(location.hash.startsWith('#decision=')){const revision=++decisionImportRevision;try{const envelope=await decodeDecision(location.hash.slice(10));if(revision===decisionImportRevision)await importDecision(envelope,revision);}catch(e){if(revision===decisionImportRevision)toast(e.message||'Invalid decision link.');}return;}
  if(!location.hash.startsWith('#shared='))return;
  decisionImportRevision++;
  try{if(location.hash.length>18000)throw Error('Legacy link too large.');const raw=JSON.parse(decodeURIComponent(location.hash.slice(8)));if(!runCalculator([],raw.constraints,raw.workload,raw.weights).success)throw Error('invalid');const values=raw.priorityValues;if(!values||!PRIORITY_KEYS.every(k=>finite(values[k])&&values[k]>=0&&values[k]<=100)||!validateWeights(normalizePriorities(values))||PRIORITY_KEYS.some(k=>Math.abs(normalizePriorities(values)[k]-raw.weights[k])>1e-9))throw Error('invalid weights');sharedLocked=false;sharedArtifact=null;lockedAnalysis=null;writeInputs(raw.constraints,raw.workload);writePriorityValues(values);$('ranking-mode').value='custom';$('scenario').value='custom';setSharedLocked(true);analyze();toast('Legacy inputs-only link. It does not contain the sender’s model evidence; export a full decision to reproduce a frontier.');}catch{toast('Invalid shared scenario link.');}
}
function matchingCatalog(q=$('model-search').value.trim().toLowerCase()){return (catalogFilter==='workspace'?models:allModels()).filter(m=>catalogFilter!=='evidence'||(!m.demo&&publishedIdentities.has(m.id))).filter(m=>catalogFilter!=='free'||(!m.demo&&m.free_to_run===true&&m.executable===true)).filter(m=>`${m.name} ${m.provider||''} ${m.id} ${[...(publishedIdentities.get(m.id)?.checkpoints||[])].join(' ')}`.toLowerCase().includes(q));}
function importListings(rows){if(sharedLocked){toast('Unlock the snapshot before importing models.');return 0;}let count=0;const ids=new Set(models.map(m=>m.id));for(const m of rows){if(models.length>=5000)break;if(!m||ids.has(m.id)||m.demo||validateModel(m,{allowUnknown:true}).length)continue;models.push({...m,demo:false});ids.add(m.id);count++;}inspectionActive=false;candidatePage=0;analyze();return count;}
function applyColumnVisibility(){for(const input of document.querySelectorAll('[data-column]')){const i=Number(input.dataset.column);for(const tr of document.querySelectorAll('.candidates-table tr'))if(tr.children[i])tr.children[i].hidden=!input.checked;}}
function renderSensitivity(){const host=$('sensitivity-output');host.replaceChildren();if(!analysis?.success)return;const rows=analysis.rankedModels.length?analysis.rankedModels.slice(0,6):analysis.evaluatedModels.filter(r=>finite(r.monthlyCost)).slice(0,6);const chosen=analysis.evaluatedModels.find(r=>r.model.id===selectedId&&finite(r.monthlyCost));if(chosen&&!rows.includes(chosen))rows.unshift(chosen);host.append(node('p','Costs at 80%, 100% and 120% of monthly tokens and requests; all other assumptions unchanged. Quality and speed are held constant.','field-hint'));if(!rows.length){host.append(node('p','Add valid prices to see sensitivity.'));return;}const grid=node('div',undefined,'table-scroll'),table=node('table',undefined,'research-table'),head=node('tr');for(const text of ['Candidate','−20%','Base','+20%'])head.append(node('th',text));table.append(head);for(const row of rows){const tr=node('tr');tr.append(node('th',row.model.name));for(const x of sensitivityCosts(row.model,workload)){const td=node('td',money(x.cost));if(finite(x.cost)&&x.cost>constraints.budget)td.className='research-over';tr.append(td);}table.append(tr);}grid.append(table);host.append(grid);
  const graphRows=rows.map(r=>({name:r.model.name,values:sensitivityCosts(r.model,workload,[.5,.8,1,1.2,1.5,2]).map(x=>x.cost)})).filter(r=>r.values.every(finite));if(graphRows.length){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 320 128');svg.setAttribute('role','img');svg.setAttribute('aria-label','Estimated monthly cost versus volume, from half to twice baseline; exact 80, 100 and 120 percent readings in table.');svg.classList.add('research-curve');const max=Math.max(1,constraints.budget,...graphRows.flatMap(r=>r.values));const xs=[.5,.8,1,1.2,1.5,2];const X=f=>28+(f-.5)/1.5*276,Y=v=>102-v/max*84;function add(tag,attrs,text){const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text)e.textContent=text;svg.append(e);return e;}add('path',{d:'M28 12V102H304',fill:'none',stroke:'currentColor',opacity:'.35'});add('line',{x1:28,x2:304,y1:Y(constraints.budget),y2:Y(constraints.budget),stroke:'currentColor','stroke-dasharray':'4 4',opacity:'.6'});add('text',{x:29,y:Math.max(10,Y(constraints.budget)-4),fill:'currentColor','font-size':'9'},'Budget');const palette=['#1b8dd0','#d88d38','#a783e5','#279b82','#d16a85','#8d9ba8','#889c36'];const legend=node('div',undefined,'research-curve-legend');graphRows.forEach((r,i)=>{const c=palette[i%palette.length];add('polyline',{points:r.values.map((v,j)=>`${X(xs[j])},${Y(v)}`).join(' '),fill:'none',stroke:c,'stroke-width':'2'});const l=node('span',r.name);l.style.borderLeft=`3px solid ${c}`;legend.append(l);});for(const x of [.5,1,1.5,2])add('text',{x:X(x),y:116,'text-anchor':'middle',fill:'currentColor','font-size':'10'},`${x}×`);host.append(svg,legend);}
  if(workload.peakQps>0&&(workload.latencyStatistic||'mean')==='mean'){const row=chosen||rows[0];if(finite(row.estimatedLatency))host.append(node('p',`At ${number(workload.peakQps)} peak requests/s and ${seconds(row.estimatedLatency)} estimated mean response time, roughly ${number(workload.peakQps*row.estimatedLatency)} simultaneous in-flight requests would be implied (${row.model.name}; steady-state approximation). Concurrent users entered: ${number(workload.concurrentUsers)}. Not a provider throughput or SLA guarantee.`,'field-hint'));}
}
function refreshScenarioSelects(){for(const id of ['scenario-left','scenario-right']){const el=$(id),old=el.value;el.replaceChildren(new Option('Choose saved scenario',''));for(const [i,r]of scenarioRecords.entries())el.append(new Option(r.name,String(i)));el.value=old;}}
function scenarioFromSelect(id){const v=$(id).value;return v===''?null:scenarioRecords[Number(v)];}
function initializeResearch(){
  for(const id of ['candidate-sort','candidate-filter'])$(id).addEventListener('change',()=>{candidatePage=0;renderCandidates();});$('candidate-prev').onclick=()=>{candidatePage--;renderCandidates();};$('candidate-next').onclick=()=>{candidatePage++;renderCandidates();};for(const el of document.querySelectorAll('[data-column]'))el.onchange=applyColumnVisibility;
  $('quality-evaluations').onclick=()=>navigate('evaluations');$('changelog-open').onclick=()=>openDialog('changelog-dialog');
  $('catalog-import-matches').onclick=()=>{const matches=matchingCatalog().filter(m=>!m.demo&&!models.some(x=>x.id===m.id));if(!matches.length)return toast('No additional matching listings.');if(!confirm(`Import up to ${Math.min(matches.length,5000-models.length)} matching public listings? Missing quality and speed remain unknown.`))return;const n=importListings(matches);toast(`${n} real listings imported. Add quality and speed evidence to rank.`);};
  $('catalog-import-json').onclick=()=>$('catalog-file').click();$('catalog-file').onchange=async()=>{const file=$('catalog-file').files?.[0];if(!file)return;try{if(file.size>6e6)throw Error('File exceeds 6 MB.');const parsed=JSON.parse(await file.text());const rows=Array.isArray(parsed)?parsed:(parsed.snapshot?.models||parsed.models);if(!Array.isArray(rows)||!rows.length||rows.length>5000)throw Error('Expected 1–5000 normalized model cards, as an array or {models:[...]}.');const valid=rows.filter(m=>m&&!m.demo&&!validateModel(m,{allowUnknown:true}).length);if(!valid.length)throw Error('No valid cards. See exported JSON for the schema.');if(!confirm(`Import ${valid.length} valid cards as user-supplied, unverified evidence? Existing IDs will not be overwritten.`))return;const cleaned=valid.map(m=>({...snapshotModel(m),id:m.id.slice(0,180),name:m.name.slice(0,150),provider:String(m.provider||'Custom').slice(0,100),...Object.fromEntries([...PRICE_KEYS,'quality_score','ttft_ms','output_tokens_per_second','context_window','open_weights'].map(k=>[k,m[k]??null])),quality_evidence:{...snapshotModel(m).quality_evidence,kind:Object.keys(QUALITY_KINDS).includes(m.quality_evidence?.kind)?m.quality_evidence.kind:'user_estimate',verification:'Imported claim; unverified',scale:String(m.quality_evidence?.scale||'').slice(0,120),source:String(m.quality_evidence?.source||'Imported card; unverified').slice(0,300),method:String(m.quality_evidence?.method||'').slice(0,300),date:String(m.quality_evidence?.date||'').slice(0,10)},latency_source:String(m.latency_source||'Imported estimate; unverified').slice(0,400),demo:false,pricing_source:null,source_note:'Imported model card (unverified): '+String(m.source_note||'source not supplied').slice(0,300),executable:false,free_to_run:false}));const n=importListings(cleaned);toast(`${n} imported. ${rows.length-valid.length} invalid/demo cards skipped.`);}catch(err){toast(err.message||'Import failed.');}finally{$('catalog-file').value='';}};
  const save=$('scenario-save');save.onclick=()=>{if(!analysis?.success)return toast('Correct inputs before saving.');const name=$('scenario-name').value.trim();if(!name)return toast('Enter a scenario name.');if(scenarioRecords.length>=12)return toast('Save up to 12 scenarios; delete one first.');scenarioRecords.push({name,...snapshot(),created_at:new Date().toISOString()});refreshScenarioSelects();$('scenario-left').value=String(scenarioRecords.length-1);saveWorkspace();toast('Scenario saved in this browser.');};
  $('scenario-load').onclick=()=>{const r=scenarioFromSelect('scenario-left');if(!r||sharedLocked)return;writeInputs(r.constraints,r.workload);writePriorityValues(r.priorityValues);$('ranking-mode').value='custom';$('scenario').value='custom';analyze();};
  $('scenario-delete').onclick=()=>{const r=scenarioFromSelect('scenario-left');if(!r)return;scenarioRecords.splice(scenarioRecords.indexOf(r),1);refreshScenarioSelects();$('scenario-output').replaceChildren();saveWorkspace();};
  $('scenario-diff').onclick=compareScenarios;refreshScenarioSelects();
  const exportOptions=$('export-dialog').querySelector('.export-options');exportOptions.append(button('Markdown decision memo',()=>{exportMemo();$('export-dialog').close();},'button secondary'),button('Share full decision',shareScenario,'button secondary'));
  const banner=node('div',undefined,'welcome-tip research-shared');banner.id='shared-scenario-banner';banner.hidden=true;banner.append(node('span','Locked decision · the supplied evidence is frozen.'),button('Unlock and edit',()=>{setSharedLocked(false);sharedArtifact=null;history.replaceState(null,'','#select');analyze();},'button secondary compact'));$('demo-banner').before(banner);
}


function compareScenarios(){
  const a=scenarioFromSelect('scenario-left'),b=scenarioFromSelect('scenario-right'),host=$('scenario-output');host.replaceChildren();
  if(!a||!b||a===b){host.append(node('p','Choose two different saved scenarios.'));return;}
  const left=runCalculator(activeModels(),a.constraints,a.workload,a.weights),right=runCalculator(activeModels(),b.constraints,b.workload,b.weights);
  if(!left.success||!right.success){host.append(node('p','One saved scenario is invalid.'));return;}
  const wrap=node('div',undefined,'table-scroll'),table=node('table',undefined,'research-table'),head=node('tr');for(const text of ['Setting / result',a.name,b.name])head.append(node('th',text));table.append(head);
  const line=(label,av,bv)=>{const tr=node('tr');tr.append(node('th',label),node('td',av),node('td',bv));table.append(tr);};
  line('Recommended',left.rankedModels[0]?.model.name||'None',right.rankedModels[0]?.model.name||'None');line('Eligible models',left.qualifiedModels.length,right.qualifiedModels.length);line('Pareto options',left.paretoFrontier.length,right.paretoFrontier.length);
  for(const k of new Set([...Object.keys(a.constraints),...Object.keys(b.constraints)]))line(k,String(a.constraints[k]??'Not supplied'),String(b.constraints[k]??'Not supplied'));
  for(const k of new Set([...Object.keys(a.workload),...Object.keys(b.workload)]))if(a.workload[k]!==b.workload[k])line(k,String(a.workload[k]??'Default'),String(b.workload[k]??'Default'));
  line('Quality / cost / latency weights',Object.values(a.weights).map(x=>number(x*100)+'%').join(' / '),Object.values(b.weights).map(x=>number(x*100)+'%').join(' / '));
  const byId=new Map(right.evaluatedModels.map(x=>[x.model.id,x]));for(const x of left.evaluatedModels.slice(0,50)){const y=byId.get(x.model.id);line(x.model.name,(x.qualified?'Fit':'Excluded')+' · '+money(x.monthlyCost)+' · score '+number(x.weightedScore===null?null:x.weightedScore*100),(y?.qualified?'Fit':'Excluded')+' · '+money(y?.monthlyCost)+' · score '+number(y?.weightedScore===null?null:y?.weightedScore*100));}wrap.append(table);host.append(wrap,node('p','Both scenarios use the same current evidence. The table includes the first 50 candidates. Capture a Decision snapshot to preserve prices, sources and scores permanently.','field-hint'));
}

function readStorage(key) { try { return JSON.parse((accountId && key===STORAGE ? sessionStorage : localStorage).getItem(key)); } catch { return null; } }
function readTextStorage(key) { try { return localStorage.getItem(key); } catch { return null; } }
function storeText(key, value) { try { (accountId && key===STORAGE ? sessionStorage : localStorage).setItem(key, value); return true; } catch { return false; } }
function saveWorkspace() { if(sharedLocked)return;clearTimeout(workspaceSaveTimer);const save=()=>{if(sharedLocked)return;const ok=storeText(STORAGE, JSON.stringify({ models, comparison: [...comparison], selectedId, constraints, workload, priority: $('ranking-mode').value, priorityValues: readPriorityValues(), scenario: $('scenario').value, exampleApplied, demoOptIn, discoveryInitialized, shortlist:[...shortlist], scenarioRecords, qualityHistory }));if(!ok)$('workspace-status').textContent='Browser storage full · export your work';};if(models.length>=300)workspaceSaveTimer=setTimeout(save,400);else save(); }
function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5200); }
function announceChange() { window.dispatchEvent(new CustomEvent('constraint:statechange', { detail: { valid: analysis?.success === true, models: models.length } })); }

function navigate(view, focus = false) {
  if (!VIEWS[view]) view = 'select';
  currentView = view;
  document.querySelectorAll('.view').forEach(element => { element.hidden = element.id !== view + '-view'; element.classList.toggle('active-view', !element.hidden); });
  document.querySelectorAll('[data-view]').forEach(control => { const active = control.dataset.view === view; control.classList.toggle('active', active); if (active) control.setAttribute('aria-current', 'page'); else control.removeAttribute('aria-current'); });
  $('page-title').textContent = VIEWS[view][0]; $('page-subtitle').textContent = VIEWS[view][1];
  $('scenario-control').hidden = view === 'playground' || view === 'evaluations' || view === 'decisions';
  $('export-open').hidden = view === 'playground' || view === 'evaluations' || view === 'decisions';
  $('data-notice').hidden = view === 'playground';
  document.title = 'Constraint — ' + VIEWS[view][0];
  try { if(!sharedLocked)history.replaceState(null, '', '#' + view); } catch { /* File previews may have restricted history. */ }
  if (view === 'select') chart.update({ mode: chartMode });
  if (view === 'compare') { renderCompare(); if (lab && !catalog.length) loadCatalog(); }
  if (view === 'playground') lab?.enterPlayground?.();if(view==='decisions'){operationsTools?.showRecords();reviewTools?.onEnter();operationsTools?.onEnter();}
  if (focus) { $('page-title').tabIndex = -1; $('page-title').focus({ preventScroll: true }); }
}
document.querySelectorAll('[data-view]').forEach(control => control.addEventListener('click', () => navigate(control.dataset.view)));
window.addEventListener('hashchange', () => {if(location.hash.startsWith('#decision=')||location.hash.startsWith('#shared='))readShared();else navigate(location.hash.slice(1));});
document.querySelector('.brand').addEventListener('click', event => { event.preventDefault(); navigate('select'); });

function syncTheme() {
  const dark = document.documentElement.dataset.theme !== 'light';
  $('theme-toggle').replaceChildren(icon(dark ? 'sun' : 'moon'));
  $('theme-toggle').setAttribute('aria-label', 'Switch to ' + (dark ? 'light' : 'dark') + ' mode');
  $('theme-toggle').title = $('theme-toggle').getAttribute('aria-label');
}
$('theme-toggle').addEventListener('click', () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = next; storeText('constraint.theme.v9', next); syncTheme(); });
function syncMotion() { const enabled = document.documentElement.dataset.motion !== 'off'; $('motion-toggle').replaceChildren(document.createTextNode('Motion ' + (enabled ? 'on' : 'off') + ' '), node('span', undefined, 'mini-toggle')); $('motion-toggle').setAttribute('aria-pressed', String(enabled)); }
$('motion-toggle').addEventListener('click', () => { const value = document.documentElement.dataset.motion === 'off' ? 'on' : 'off'; document.documentElement.dataset.motion = value; storeText('constraint.motion.v9', value); syncMotion(); });
syncTheme(); syncMotion();

function openDialog(id) { $(id).showModal(); }
document.querySelectorAll('[data-close-dialog]').forEach(control => control.addEventListener('click', () => control.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target !== dialog) return; const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); }));
$('settings-toggle').onclick = () => { $('api-base').value = apiBase; openDialog('settings-dialog'); };
$('settings-form').addEventListener('submit', event => { event.preventDefault(); if (lab?.hasActiveJob()) { toast('Stop the active model run before changing the API address.'); return; } try { const url = new URL($('api-base').value.trim()); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error(); apiBase = url.href.replace(/\/$/, ''); storeText('constraint.api.v9', apiBase); $('settings-dialog').close(); lab?.connectionChanged(currentView === 'playground'); assuranceTools?.checkBuild(); toast('API address saved. Checking the connection…'); } catch { $('api-base').setCustomValidity('Enter an HTTP or HTTPS address without credentials, query parameters or fragments.'); $('api-base').reportValidity(); } });
$('api-base').addEventListener('input', () => $('api-base').setCustomValidity(''));
for (const id of ['methodology-open', 'chart-info']) $(id).onclick = () => openDialog('methodology-dialog');
$('export-open').onclick = () => { if (!analysis?.success) return toast('Correct the calculator inputs before exporting.'); openDialog('export-dialog'); };

function readPriorityValues() { return Object.fromEntries(PRIORITY_KEYS.map(key => [key, $('weight-' + key).valueAsNumber])); }
function writePriorityValues(values) { for (const key of PRIORITY_KEYS) $('weight-' + key).value = values[key]; }
function setPriorityPreset(preset) { writePriorityValues(Object.fromEntries(PRIORITY_KEYS.map(key => [key, Math.round((WEIGHTS[preset] || DEFAULT_WEIGHTS)[key] * 100)]))); }
function readInputs() {
  constraints = { budget: $('budget').valueAsNumber, minQuality: $('quality').valueAsNumber, maxLatency: $('maxLatency').valueAsNumber, requiredContext: $('requiredContext').valueAsNumber, requiresOpenWeights: $('requireOpenWeights').checked, qualityScale:$('quality-scale').value.trim(),qualityDimension:$('quality-dimension').value };
  workload = { inputTokens: $('inputTokens').valueAsNumber, outputTokens: $('outputTokens').valueAsNumber, avgResponseTokens: $('avgRespTokens').valueAsNumber, ...Object.fromEntries(Object.keys(ASSUMPTIONS).map(key=>[key,$('assume-'+key).value===''&&ASSUMPTIONS[key]===null?null:$('assume-'+key).valueAsNumber])) };
  const extra=workbenchTools?.readExtras();if(extra){Object.assign(constraints,extra.constraints);Object.assign(workload,extra.workload);}if(assuranceTools)constraints.evidencePolicy=assuranceTools.readPolicy();const method=scienceTools?.readMethod();if(method)constraints.decisionMethod=method;weights = normalizePriorities(readPriorityValues());if(sharedLocked&&sharedArtifact){constraints=structuredClone(sharedArtifact.snapshot.inputs.constraints);workload=structuredClone(sharedArtifact.snapshot.inputs.workload);weights={...sharedArtifact.snapshot.inputs.weights};}
  for (const key of PRIORITY_KEYS) { const percent = number(weights[key] * 100) + '%'; $('weight-' + key + '-value').textContent = percent; $('summary-weight-' + key).textContent = percent; $('summary-bar-' + key).style.setProperty('--weight', (weights[key] * 100) + '%'); $('weight-' + key).style.setProperty('--range-progress', $('weight-' + key).value + '%'); }
  $('mobile-constraint-summary').textContent = `${money(constraints.budget)} / mo · Q ≥ ${number(constraints.minQuality)} · ≤ ${seconds(constraints.maxLatency)}`;
  $('quality-value').replaceChildren(document.createTextNode(number(constraints.minQuality) + ' '), node('span', '/ 100'));
  $('quality').style.setProperty('--range-progress', constraints.minQuality + '%');
  $('workload-summary').textContent = compact(workload.inputTokens) + ' input · ' + compact(workload.outputTokens) + ' output';
}
function writeInputs(c, w) {
  if(sharedLocked)return;
  restoring = true; inspectionActive = false;
  for (const [id, key] of Object.entries({ budget: 'budget', quality: 'minQuality', maxLatency: 'maxLatency', requiredContext: 'requiredContext' })) $(id).value = c[key];
  $('requireOpenWeights').checked = c.requiresOpenWeights; $('quality-scale').value=c.qualityScale||'';if(c.qualityDimension&&![...$('quality-dimension').options].some(o=>o.value===c.qualityDimension))$('quality-dimension').append(new Option(c.qualityDimension,c.qualityDimension));$('quality-dimension').value=c.qualityDimension||'overall';
  for(const key of Object.keys(ASSUMPTIONS)) $('assume-'+key).value=w[key]??ASSUMPTIONS[key];
  for (const [id, key] of Object.entries({ inputTokens: 'inputTokens', outputTokens: 'outputTokens', avgRespTokens: 'avgResponseTokens' })) $(id).value = w[key];
  workbenchTools?.writeExtras(c,w);assuranceTools?.writePolicy(c.evidencePolicy);scienceTools?.writeMethod(c.decisionMethod);restoring = false;
}
researchTools=mountResearchUI({getState:researchState,editModel,navigate,toast,download,applyWeights:next=>{if(sharedLocked)return toast('Unlock this snapshot to change priorities.');writePriorityValues(Object.fromEntries(Object.entries(next).map(([k,v])=>[k,v*100])));$('ranking-mode').value='custom';analyze();},applyGap:g=>{if(sharedLocked)return toast('Unlock this snapshot first.');if(!confirm('Apply the displayed constraint changes for '+g.name+'?'))return;const next={...constraints};for(const x of g.gaps){if(x.constraint.startsWith('qualityMinimums.')){const dim=x.constraint.slice('qualityMinimums.'.length);next.qualityMinimums={...next.qualityMinimums,[dim]:{...next.qualityMinimums?.[dim],min:x.required}};}else next[x.constraint]=x.required;}writeInputs(next,workload);analyze();},applyObservedScope:scope=>{if(sharedLocked)return toast('Unlock this decision first.');const {queueScenario,latencyProfileId,...base}=workload;writeInputs(constraints,{...base,...scope,additionalNetworkMs:0,additionalQueueMs:0,latencyStatistic:'mean'});$('scenario').value='custom';analyze();},onSaveDecision:()=>reviewTools?.capture(),onShare:shareScenario,onExportMemo:exportMemo,renderOptimizer:(host,state)=>workbenchTools?.renderOptimizer(host,state)});
reviewTools=mountReviewUI({getState:researchState,getApiBase:()=>apiBase,navigate,toast,download,importDecision,accountId,guestMode,onValidate:validateCandidate,onValidateShortlist:validateShortlist,onAuditExport:freezeAudit});
workbenchTools=mountWorkbench({getState:researchState,getApiBase:()=>apiBase,navigate,toast,download,editModel,patchModel:patchEvidence,onValidate:validateCandidate,onMeasure:model=>lab?.prepareMeasurement(model),showDiagnostics:pane=>researchTools.focusPane(pane),applyInputs:(c,w,nextWeights)=>{if(sharedLocked)return toast('Unlock the snapshot first.');writeInputs(c,w);if(nextWeights){writePriorityValues(Object.fromEntries(Object.entries(nextWeights).map(([k,v])=>[k,v*100])));$('ranking-mode').value='custom';}$('scenario').value='custom';analyze();},onChange:()=>{researchTools?.render();workbenchTools?.renderScenarios();}});
const primaryEvidenceButton=button('Start with public benchmarks',()=>decisionLoopTools?.open('catalog'),'button secondary compact');primaryEvidenceButton.id='start-public-benchmarks';$('browse-real').after(primaryEvidenceButton);
const publicEvidenceButton=button('Find benchmarked models',()=>workbenchTools.openBenchmarkLibrary(),'button secondary compact');publicEvidenceButton.id='catalog-public-evidence';$('catalog-import-matches').before(publicEvidenceButton);
assuranceTools=mountAssuranceUI({getState:researchState,getApiBase:()=>apiBase,onChange:()=>analyze(),onEvidence:model=>workbenchTools.openEvidence(model),onValidate:validateCandidate,onShortlist:()=>validateShortlist(),navigate});
operationsTools=mountOperationsUI({getApiBase:()=>apiBase,guestMode,navigate,toast,download,accountId});
trustAuditTools=mountTrustAudit({host:$('evidence-readiness'),getState:researchState,onEdit:id=>{const m=models.find(x=>x.id===id);if(m)editModel(m);},onCatalog:browseRealModels,onValidate:validateShortlist,onDecisions:()=>navigate('decisions'),onAssumptions:()=>{const e=$('cost-assumptions');e.open=true;e.scrollIntoView({behavior:'smooth',block:'center'});e.querySelector('summary')?.focus();}});
scienceTools=mountScienceUI({getState:researchState,download});
decisionLoopTools=mountDecisionLoop({getState:researchState,getCatalog:()=>catalog,loadCatalog:()=>lab.refreshCatalog(),getApiBase:()=>apiBase,applyCohort:applyPublicCohort,applyMethod:m=>{if(sharedLocked)return;scienceTools.writeMethod(m);analyze();},applyPriorities:p=>{if(sharedLocked)return;writePriorityValues(p);$('ranking-mode').value='custom';analyze();},validate:()=>validateShortlist(),test:testModel,openMeasurement:m=>lab?.prepareMeasurement(m),compare:()=>{comparison=new Set([...shortlist].slice(0,6));saveWorkspace();navigate('compare');},freeze:()=>freezeAudit(),operate:()=>{navigate('decisions');operationsTools?.showMonitoring?.();},openScience:()=>scienceTools.open(),openBenchmark:()=>workbenchTools.openBenchmarkLibrary(),canAutoSeed:()=>!discoveryInitialized&&!demoOptIn&&!models.length&&currentView==='select'&&!sharedLocked,onStarter:()=>{discoveryInitialized=true;},onAssociations:identities=>{publishedIdentities=identities;if(currentView==='compare')renderCatalog();},toast});
const platformTools=mountPlatformUI({getState:researchState,patchModel:patchEvidence,download,getApiBase:()=>apiBase,navigate,onValidate:validateCandidate,toast});
const platformButton=button('Platform research tools',()=>platformTools.open('coverage'),'button secondary compact');platformButton.id='platform-tools';primaryEvidenceButton.after(platformButton);
const tariffButton=button('Volume tariffs & plugins',()=>platformTools.open('tariff'),'button secondary compact');tariffButton.id='platform-tariff-button';$('cost-assumptions').append(tariffButton);
const uncertaintyButton=button('Joint uncertainty & hierarchical inference',()=>platformTools.open('uncertainty'),'button secondary compact');uncertaintyButton.id='platform-uncertainty-button';$('science-method-panel').append(uncertaintyButton);
if(!saved)scienceTools.writeMethod(DEFAULT_METHOD);
evaluationImportTools=mountEvaluationImport({getModels:()=>activeModels(),onApply:m=>{if(!patchEvidence(m))return false;writeInputs({...constraints,qualityDimension:'overall',qualityScale:m.quality_evidence.scale,decisionMethod:m.quality_evidence.protocol_version?{...DEFAULT_METHOD}:constraints.decisionMethod},workload);analyze();return true;},onToast:toast});
$('open-local-evidence-import').addEventListener('click',()=>evaluationImportTools.open());

if (saved?.constraints && saved?.workload && runCalculator([], saved.constraints, saved.workload).success) {
  writeInputs(saved.constraints, saved.workload);
  if (saved.priority === 'custom' && PRIORITY_KEYS.every(key => Number.isInteger(saved.priorityValues?.[key]) && saved.priorityValues[key] >= 0 && saved.priorityValues[key] <= 100) && PRIORITY_KEYS.some(key => saved.priorityValues[key] > 0)) { $('ranking-mode').value = 'custom'; writePriorityValues(saved.priorityValues); } else if (WEIGHTS[saved.priority]) { $('ranking-mode').value = saved.priority; setPriorityPreset(saved.priority); }
  if (['support', 'support50k', 'coding', 'research', 'custom'].includes(saved.scenario)) $('scenario').value = saved.scenario;
}
// One synchronous calculation per actual input edit; chart draws the same snapshot on the next frame.
function inputSignature() { return JSON.stringify([...['budget','quality','maxLatency','requiredContext','inputTokens','outputTokens','avgRespTokens','ranking-mode','quality-scale','quality-dimension',...Object.keys(ASSUMPTIONS).map(key=>'assume-'+key),...PRIORITY_KEYS.map(key=>'weight-'+key)].map(id=>$(id).value),$('requireOpenWeights').checked,workbenchTools?.readExtras(),assuranceTools?.readPolicy(),scienceTools?.readMethod()]); }
function queueAnalysis(event) {
  // Number fields also emit change on blur. Do not destroy freshly rendered clickable results twice.
  if (sharedLocked || restoring || inputSignature() === lastInputSignature) return;
  const id = event?.target?.id;
  if (id === 'ranking-mode' && WEIGHTS[$('ranking-mode').value]) setPriorityPreset($('ranking-mode').value);
  if (PRIORITY_KEYS.some(key => id === 'weight-' + key)) $('ranking-mode').value = 'custom';
  $('scenario').value = 'custom'; inspectionActive = false; candidatePage=0; analyze();
}
$('calculator-form').addEventListener('input', queueAnalysis);
$('calculator-form').addEventListener('change', queueAnalysis);
$('calculator-form').addEventListener('submit', event => { event.preventDefault(); inspectionActive = false; analyze(); });
function applySupportExample() { if(sharedLocked)return toast('Unlock shared inputs to apply a preset.');exampleApplied=true; exampleExpanded=false; writeInputs({...constraints,...DEFAULT_CONSTRAINTS,qualityMinimums:constraints.qualityMinimums,evidencePolicy:constraints.evidencePolicy,decisionMethod:constraints.decisionMethod}, SUPPORT_WORKLOAD); $('scenario').value='support50k'; inspectionActive=false; document.body.classList.remove('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded','true'); $('constraints-toggle-text').textContent='Hide constraints'; analyze(); toast('Example applied: 50,000 messages per month.'); }
function syncExampleCard() {
  const original = Object.keys(DEFAULT_CONSTRAINTS).every(key=>constraints[key]===DEFAULT_CONSTRAINTS[key]) && Object.keys(SUPPORT_WORKLOAD).every(key=>workload[key]===SUPPORT_WORKLOAD[key]);
  const sameWorkload = Object.keys(SUPPORT_WORKLOAD).every(key=>workload[key]===SUPPORT_WORKLOAD[key]);
  $('example-starter').classList.toggle('is-compact', !exampleExpanded);
  $('example-body').hidden = !exampleExpanded;
  $('example-expand').hidden = !exampleApplied;
  $('example-expand').textContent = exampleExpanded ? 'Collapse example' : 'Show example';
  $('example-expand').setAttribute('aria-expanded', String(exampleExpanded));
  $('example-status').textContent = !exampleApplied ? 'START WITH AN EXAMPLE' : original ? 'EXAMPLE APPLIED' : sameWorkload ? 'EXAMPLE · CUSTOM LIMITS' : 'EXAMPLE AVAILABLE';
  $('example-title').textContent = exampleApplied && !original && !sameWorkload ? 'Support workload preset' : '50k support messages / month';
  $('welcome-example').hidden = exampleApplied;
}
$('example-expand').onclick = () => { exampleExpanded=!exampleExpanded; syncExampleCard(); };
$('apply-support-example').onclick = applySupportExample;
$('welcome-example').onclick = applySupportExample;
$('scenario').addEventListener('change', () => {
  const preset = $('scenario').value;
  if (preset === 'custom') return;
  if (preset === 'support50k') { applySupportExample(); return; }
  const presets = { support: { c: DEFAULT_CONSTRAINTS, w: DEFAULT_WORKLOAD }, coding: { c: { budget: 100, minQuality: 90, maxLatency: 12, requiredContext: 64000, requiresOpenWeights: false }, w: { inputTokens: 6000000, outputTokens: 2000000, avgResponseTokens: 500 } }, research: { c: { budget: 200, minQuality: 90, maxLatency: 20, requiredContext: 128000, requiresOpenWeights: false }, w: { inputTokens: 25000000, outputTokens: 3000000, avgResponseTokens: 800 } } };
  writeInputs({...constraints,...presets[preset].c,qualityMinimums:constraints.qualityMinimums,evidencePolicy:constraints.evidencePolicy,decisionMethod:constraints.decisionMethod}, presets[preset].w); inspectionActive = false; analyze();
});
function selectModel(id) {
  if (!analysis?.success || !models.some(model => model.id === id)) return;
  inspectionActive = true; selectedId = id; chart.update({ selectedId }); renderCandidates(); renderRecommendation(); renderSensitivity();researchTools?.render();assuranceTools?.render();
  const row = $('candidate-rows').children; for (const tr of row) if (tr.dataset.modelId === id) tr.classList.add('selection-pulse');
  $('recommendation-content').classList.remove('selection-pulse'); void $('recommendation-content').offsetWidth; $('recommendation-content').classList.add('selection-pulse');
  saveWorkspace();
}
function followRecommendation() { inspectionActive = false; analyze(); }
function demoLabel(model) { return isModifiedDemo(model, SAMPLE_MODELS) ? 'Modified demo' : 'Demo'; }
function demoTag(model) { const tag = node('span', demoLabel(model), 'guide-demo-tag' + (isModifiedDemo(model, SAMPLE_MODELS) ? ' modified-demo' : '')); tag.title = isModifiedDemo(model, SAMPLE_MODELS) ? 'You modified this demo model. These are still fictional metrics.' : 'Fictional model; invented metrics.'; return tag; }

const chart = new TradeoffChart($('chart-host'), { onSelect: selectModel });
document.querySelectorAll('[data-mode]').forEach(control => {
  control.addEventListener('click', () => { chartMode = control.dataset.mode; document.querySelectorAll('[data-mode]').forEach(tab => { tab.classList.toggle('active', tab === control); tab.setAttribute('aria-selected', String(tab === control)); }); chart.update({ mode: chartMode }); });
  control.addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const tabs = [...document.querySelectorAll('[data-mode]')]; const current = tabs.indexOf(control); const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; tabs[index].focus(); tabs[index].click(); });
});

function analyze() {
  if(models.length)discoveryInitialized=true;const revision=++analysisRevision;brushIds=null;readInputs();lastInputSignature=inputSignature();syncExampleCard();updateDemoNotice();engineDiagnostics=null;
  $('compare-count').textContent=String(comparison.size);
  if(sharedLocked&&lockedAnalysis){asyncCalculator.cancel();commitAnalysis(lockedAnalysis,0);return;}
  if(activeModels().length<300){asyncCalculator.cancel();const started=performance.now();commitAnalysis(cachedCalculator(activeModels(),constraints,workload,weights),performance.now()-started);return;}
  analysis=null;$('workspace-status').textContent='Recalculating catalog…';$('live-update-status').textContent='Updating constraints and recommendations…';$('live-update-status').dataset.state='pending';
  $('recommendation-content').replaceChildren(node('div','Recalculating against your current constraints…','engine-pending'));$('recommendation-note').textContent='The previous recommendation is suspended while this update runs.';$('candidate-rows').replaceChildren();$('candidate-count').textContent='Updating…';$('candidate-empty').hidden=true;$('rejected-details').hidden=true;$('analysis-summary').textContent='Calculating in a background worker';
  chart.update({evaluatedModels:[],paretoFrontier:[],constraints,selectedId:null});researchTools?.render();if(currentView==='compare')renderCompare();workbenchTools?.render();assuranceTools?.render();trustAuditTools?.render();scienceTools?.render();decisionLoopTools?.render();announceChange();
  asyncCalculator.analyze({models:activeModels(),constraints,workload,weights,diagnostics:true}).then(result=>{if(revision!==analysisRevision)return;engineDiagnostics=result.diagnostics;commitAnalysis(result.analysis,result.timing.computeMs,result.timing.execution);}).catch(error=>{if(revision!==analysisRevision||error.name==='AbortError')return;commitAnalysis({success:false,errors:[error.message||'Unable to calculate. Refresh and retry.']},0);});
}
function commitAnalysis(next,elapsed=0,execution='main thread'){
  analysis=next;$('input-errors').hidden=analysis.success;$('input-errors').textContent=analysis.success?'':analysis.errors.join('\n');
  $('workspace-status').textContent=analysis.success?'Analysis updated · Live':'Check your inputs';$('live-update-status').textContent=analysis.success?`Up to date · ${money(constraints.budget)} budget`:'Waiting for valid inputs';$('live-update-status').dataset.state=analysis.success?'ready':'invalid';
  if(!analysis.success){$('candidate-rows').replaceChildren();$('candidate-empty').hidden=false;$('candidate-empty').textContent='Correct the highlighted inputs to update your results.';$('candidate-count').textContent='Check inputs';$('rejected-details').hidden=true;$('analysis-summary').textContent='Waiting for valid inputs';chart.update({evaluatedModels:[],paretoFrontier:[],constraints:{},selectedId:null});$('recommendation-content').replaceChildren(node('div','Correct your inputs to calculate a recommendation.','empty-state'));$('recommendation-note').textContent='No recommendation is available for invalid inputs.';renderCompare();researchTools?.render();workbenchTools?.render();assuranceTools?.render();trustAuditTools?.render();scienceTools?.render();decisionLoopTools?.render();announceChange();return;}
  if(!inspectionActive||!selectedId||!analysis.evaluatedModels.some(r=>r.model.id===selectedId))selectedId=analysis.rankedModels[0]?.model.id||null;
  chart.update({evaluatedModels:analysis.evaluatedModels,paretoFrontier:analysis.paretoFrontier,constraints,weights,selectedId,mode:chartMode});renderCandidates();renderRecommendation();if(currentView==='compare')renderCompare();renderSensitivity();researchTools?.render();workbenchTools?.render();assuranceTools?.render();workbenchTools?.renderScenarios();updateDemoNotice();
  const readiness=discoveryAssessment(analysis.evaluatedModels,constraints);$('analysis-summary').textContent=analysis.qualifiedModels.length+' eligible · '+analysis.paretoFrontier.length+' Pareto options'+(readiness.pending?' · '+readiness.pending+' awaiting verification':'')+(readiness.reportedGap?' · '+readiness.reportedGap+' published metric gaps':'')+(readiness.outside?' · '+readiness.outside+' outside limits':'')+` · ${Number(elapsed||0).toFixed(1)} ms compute`+(execution!=='main thread'?' · '+execution:'');saveWorkspace();trustAuditTools?.render();scienceTools?.render();decisionLoopTools?.render();announceChange();
}

function fitTag(row) {
  const evidenceBlocked=constraints.evidencePolicy?.mode==='strict'&&row.evidenceReadiness?.ready===false;
  const unknown = row.unknownFields.length > 0||evidenceBlocked;
  const readiness=candidateReadiness(row,constraints);const failed=readiness.status==='outside'; const tag = node('span', undefined, 'fit-tag' + (failed ? ' bad' : unknown ? ' unknown' : row.qualified ? '' : ' bad'));
  tag.append(icon(failed ? 'close' : unknown ? 'info' : 'check', true), node('span', failed ? 'Outside limits' : readiness.status==='reported_gap' ? 'Published metric below target' : evidenceBlocked ? 'Evidence needed' : unknown ? (readiness.published?'Awaiting verification':'Missing evidence') : 'Meets limits')); tag.title=constraintIssues(row).join(' · ') || 'Meets all hard limits; ranked by weighted fit, not accuracy';
  return tag;
}
function renderCandidates() {
  if (!analysis?.success) return;
  const metricHeading=$('candidate-quality-heading');if(metricHeading){metricHeading.textContent=constraints.qualityScale?'Named metric · '+(constraints.qualityDimension||'overall'):'Quality / 100';metricHeading.title=constraints.qualityScale||'Supply a named comparable scale.';}
  $('candidate-count').textContent = analysis.evaluatedModels.length + ' model' + (analysis.evaluatedModels.length === 1 ? '' : 's');
  const host = $('candidate-rows'); host.replaceChildren();
  const filter=$('candidate-filter').value, sort=$('candidate-sort').value;
  const rows=analysis.evaluatedModels.filter(r=>(!brushIds||brushIds.has(r.model.id))&&(filter==='all'||filter==='fit'&&r.qualified||filter==='outside'&&r.failedConstraints.length||filter==='unknown'&&(r.unknownFields.length||r.evidenceReadiness?.ready===false)||filter==='shortlist'&&shortlist.has(r.model.id)));const rankIndex=new Map(analysis.rankedModels.map((r,i)=>[r.model.id,i]));
  const compareNumber=(a,b,descending=false)=>finite(a)&&finite(b)?(descending?b-a:a-b):finite(a)?-1:finite(b)?1:0;
  rows.sort((a,b)=>sort==='name'?a.model.name.localeCompare(b.model.name):sort==='cost'?compareNumber(a.monthlyCost,b.monthlyCost):sort==='quality'?compareNumber(rowQuality(a),rowQuality(b),true):sort==='latency'?compareNumber(a.estimatedLatency,b.estimatedLatency):compareNumber(a.weightedScore,b.weightedScore,true));
  const pageSize=25; candidatePage=Math.max(0,Math.min(candidatePage,Math.ceil(rows.length/pageSize)-1));
  $('candidate-page').textContent=rows.length?`${candidatePage*pageSize+1}–${Math.min(rows.length,(candidatePage+1)*pageSize)} of ${rows.length}`:'0 results';
  $('candidate-prev').disabled=candidatePage===0; $('candidate-next').disabled=(candidatePage+1)*pageSize>=rows.length;
  for (const row of rows.slice(candidatePage*pageSize,(candidatePage+1)*pageSize)) {
    const tr = node('tr'); tr.dataset.modelId = row.model.id; tr.tabIndex = 0; tr.classList.toggle('selected', row.model.id === selectedId); tr.setAttribute('aria-selected', String(row.model.id === selectedId)); tr.setAttribute('aria-label', `${row.model.name}: ${money(row.monthlyCost)} per month, ${constraints.qualityDimension||'quality'} ${number(rowQuality(row))}, response ${seconds(row.estimatedLatency)}. Select to inspect.`);
    tr.addEventListener('click', () => selectModel(row.model.id)); tr.addEventListener('keydown', event => { if (event.target !== tr) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectModel(row.model.id); } });
    const cell = node('td'), name = node('span', undefined, 'model-cell'); name.append(node('span', undefined, 'selection-dot'), node('span', row.model.name)); name.title = row.model.name + (row.model.demo ? ' — fictional demo; not a real benchmark' : ''); if (row.model.demo) name.append(demoTag(row.model)); if(shortlist.has(row.model.id))name.append(node('span','Shortlisted','research-badge')); cell.append(name);if(!row.model.demo&&row.qualityEvidence?.checkpoint&&row.qualityEvidence.checkpoint!==row.model.name)cell.append(node('small','Published checkpoint: '+row.qualityEvidence.checkpoint,'candidate-metric')); tr.append(cell);
    for (const value of [money(row.monthlyCost), number(rowQuality(row)), seconds(row.estimatedLatency)]) tr.append(node('td', value)); tr.children[2].title=(row.estimateBasis==='confidence_bounds'?'Lower confidence bound; point estimate '+number(row.pointEstimates?.quality)+'. ':'')+qualityDescription(row.model);if(!row.model.demo&&finite(rowQuality(row))){if(row.qualityEvidence?.scale){tr.children[2].append(node('small',(row.qualityDimension||constraints.qualityDimension||'overall')+' · '+(row.qualityEvidence.metric||'metric')+' · '+(row.qualityEvidence.unit||'points'),'candidate-metric'),node('small',row.qualityEvidence.scale,'candidate-metric'));}const bounds=scoreInterval(row,constraints,weights);if(bounds.axes.quality)tr.children[2].append(node('small',`Interval ${number(bounds.axes.quality.low)}–${number(bounds.axes.quality.high)} · n=${bounds.axes.quality.n}`,'candidate-metric'));if(row.qualityEvidence?.discovery_only)tr.children[2].append(node('small','Discovery only','research-badge'));tr.children[2].append(node('span',row.qualityEvidence?.kind==='exact_match'?'Exact match':row.qualityEvidence?.kind==='golden_set'?'Judge / mixed':row.qualityEvidence?.kind==='public_benchmark'?'Benchmark':row.qualityEvidence?.kind==='human'?'Human grade':'Estimate','research-badge'));} tr.children[3].title=(row.estimateBasis==='confidence_bounds'?'Upper confidence bound; point estimate '+seconds(row.pointEstimates?.latency)+'. ':'')+latencyDescription(row.model);if(row.estimateBasis==='confidence_bounds'){tr.children[2].append(node('small','Lower bound','research-badge'));tr.children[3].append(node('small','Upper bound','research-badge'));}
    const status = node('td'); status.append(fitTag(row));
    const issues = constraintIssues(row);
    if (issues.length) {
      const reasonText = issues.join(' · ');
      const reasons = node('span', reasonText, 'candidate-reasons');
      status.append(reasons); tr.title = reasonText; status.title = reasonText;
      tr.setAttribute('aria-label', tr.getAttribute('aria-label') + ' ' + reasonText);
    }
    tr.append(status);
    const score = node('td', row.qualified && finite(row.weightedScore) ? number(row.weightedScore * 100) : '—', 'candidate-score'); score.title = row.qualified ? `Rank #${(rankIndex.get(row.model.id)??-1)+1} · Weighted fit, not accuracy` : 'Not ranked: hard limits or required evidence not satisfied'; score.setAttribute('aria-label', row.qualified ? `Weighted fit ${score.textContent} out of 100` : 'Not ranked'); const bounds=scoreInterval(row,constraints,weights);if(bounds.lower!==null)score.append(node('small',`${number(bounds.lower*100)}–${number(bounds.upper*100)} conditional`,'candidate-metric'));else{const d=candidateReadiness(row,constraints);if(d.interval)score.append(node('small',`${number(d.interval.low*100)}–${number(d.interval.high*100)} discovery only`,'candidate-metric'));}tr.append(score);
    const action = node('td'), edit = button(row.unknownFields.length||row.evidenceReadiness?.ready===false?'Add evidence':'⋯', event => { event.stopPropagation(); if(row.evidenceReadiness?.ready===false)assuranceTools.openReadiness(row.model.id);else if(row.unknownFields.length)workbenchTools.openEvidence(row.model);else editModel(row.model); }, 'row-action'); edit.title = 'Edit evidence for ' + row.model.name; edit.setAttribute('aria-label', 'Edit ' + row.model.name); action.append(edit);if(!row.model.demo){const add=button(shortlist.has(row.model.id)?'Shortlisted':'Shortlist',event=>{event.stopPropagation();toggleShortlist(row.model.id);},'row-action shortlist-action');add.setAttribute('aria-pressed',String(shortlist.has(row.model.id)));add.setAttribute('aria-label',(shortlist.has(row.model.id)?'Remove ':'Add ')+row.model.name+(shortlist.has(row.model.id)?' from shortlist':' to shortlist'));action.append(add);}tr.append(action);host.append(tr);
  }
  $('candidate-empty').hidden = rows.length > 0;
  if (!rows.length) $('candidate-empty').textContent = analysis.evaluatedModels.length ? 'No models match this table filter.' : 'Import real listings or add a model to begin. Unknown quality and speed will not be invented.';
  applyColumnVisibility();
  $('rejected-details').hidden = analysis.unqualifiedModels.length === 0;
  const unknownCount = analysis.unknownModels.length, rejectedCount = analysis.unqualifiedModels.filter(row => !row.unknownFields.length).length;
  $('rejected-count').textContent = [rejectedCount ? `${rejectedCount} outside limits` : '', unknownCount ? `${unknownCount} with missing evidence` : ''].filter(Boolean).join(' · ');
  $('rejected-models').replaceChildren();
  for (const row of analysis.unqualifiedModels.slice(0,50)) {
    const item = node('div', undefined, 'rejected-item'); item.append(node('strong', row.model.name)); const reasons = node('ul');
    if (row.unknownFields.length) reasons.append(node('li', 'Add ' + row.unknownFields.map(field => MODEL_FIELDS[field] || field).join(', ') + ' before ranking this model.'));
    const r = row.relaxations;
    if (r.budget > 0) reasons.append(node('li', `Budget: needs ${money(row.monthlyCost)} / month, ${money(r.budget)} above your limit.`));
    if (r.quality > 0) reasons.append(node('li', `Quality: ${number(rowQuality(row))}, ${number(r.quality)} points below your minimum.`));
    if (r.latency > 0) reasons.append(node('li', `Response: ${seconds(row.estimatedLatency)}, ${seconds(r.latency)} above your limit.`));
    if (r.context > 0) reasons.append(node('li', `Context: ${number(row.model.context_window)} tokens, ${number(r.context)} below your requirement.`));
    if (r.openWeights) reasons.append(node('li', 'Open weights are required; this model is listed as closed.'));
    if(row.evidenceReadiness&&!row.evidenceReadiness.ready)for(const reason of row.evidenceReadiness.reasons.slice(0,6))reasons.append(node('li',reason.detail+' '+reason.action));
    if(row.costBreakdown?.missing.length) reasons.append(node('li','Missing cost inputs: '+row.costBreakdown.missing.join(', ')));
    item.append(reasons, button(row.unknownFields.length ? 'Add missing evidence ↗' : 'Edit model evidence ↗', () => workbenchTools.openEvidence(row.model))); $('rejected-models').append(item);
  }
  if(analysis.unqualifiedModels.length>50)$('rejected-models').append(node('p','Showing first 50. Use the candidate filters for all rows or export CSV.','field-hint'));
}

function renderRecommendation() {
  if (!analysis?.success) return;
  const host = $('recommendation-content'); host.replaceChildren();
  const winner = analysis.rankedModels[0];
  const inspected = inspectionActive ? analysis.evaluatedModels.find(row => row.model.id === selectedId) : null;
  const showInspection = inspected && inspected.model.id !== winner?.model.id;
  if (!winner) {
    const empty = node('div', undefined, 'recommendation-empty');
    empty.append(node('span', models.length ? 'NO MATCH YET' : 'EMPTY WORKSPACE', 'eyebrow'), node('h2', models.length ? 'No models meet all hard limits' : 'Add your first model'), node('p', models.length ? (analysis.scaleConflict?'Model quality scores use different or unspecified scales. Choose a common evaluation scale in Comparable quality evidence, or edit your model evidence. No cross-benchmark ranking is shown.':'No model with complete evidence qualifies. Keep essential limits fixed, or review a suggested change below.') : 'Browse the real catalog or enter your own model evidence to start.'));
    const discovery=discoveryAssessment(analysis.evaluatedModels,constraints);
    if(discovery.publicCount){
      empty.replaceChildren(node('span','PUBLISHED EVIDENCE FOUND','eyebrow'),node('h2','Validate your shortlist'),node('p','No models meet all hard limits yet. The published evidence provides a starting point, not verified production fit.','field-hint'));
      const ready=discovery.provisional.filter(x=>x.status==='pending');
      const section=node('section',undefined,'provisional-recommendation');section.id='provisional-recommendation';
      section.append(node('span','VALIDATION SHORTLIST · NOT A RECOMMENDATION','eyebrow'),node('h3',ready.length?`${ready.length} candidates ready for verification`:'Review reported limits and evidence'),node('p',`${discovery.pending} awaiting evidence · ${discovery.reportedGap} published metric gaps · ${discovery.outside} outside known limits. ${discovery.qualified} fully eligible.`, 'field-hint'));
      if(!discovery.provisional.length)section.append(node('p','Published evidence is present, but prices are missing or not applicable. Add attributable rates before comparing costs.','field-hint'));
      for(const d of discovery.provisional.slice(0,3)){const row=d.row,e=row.qualityEvidence||{},card=node('div',undefined,'provisional-option');card.append(node('strong',e.checkpoint||row.model.name),node('small',row.model.id,'candidate-metric'),node('p',`${number(row.pointEstimates?.quality??rowQuality(row))} ${e.unit||'points'} · ${e.metric||e.scale} · ${money(row.monthlyCost)}/mo`),node('p',d.status==='pending'?'Verify endpoint identity and workload measurements.':d.status==='reported_gap'?'Published metric is below your chosen threshold; workload accuracy still unverified.':constraintIssues(row).join(' · '),'field-hint'));
        if(d.interval)card.append(node('p',`${number(d.interval.metric.level*100)}% ${e.metric||'metric'} interval ${number(d.interval.metric.low)}–${number(d.interval.metric.high)} (n=${d.interval.metric.n}); discovery fit range ${number(d.interval.low*100)}–${number(d.interval.high*100)}/100. Not production fit.`, 'field-hint'));
        const actions=node('div',undefined,'loop-actions');actions.append(button('Validate on golden set',()=>validateCandidate(row.model),'button primary compact'),button('Measure latency',()=>lab?.prepareMeasurement(row.model),'button secondary compact'));card.append(actions);section.append(card);}
      section.append(node('p','Discovery order uses the published metric and estimated token cost only, not unmeasured latency. No constraints were relaxed.','field-hint'));
      empty.append(section);host.append(empty);if(showInspection)host.append(renderInspected(inspected,winner));$('recommendation-note').textContent='No verified winner yet. Validate representative cases and timing before making a production decision.';return;
    }
    if (models.length) {
      const blocked=analysis.evaluatedModels.filter(r=>r.evidenceReadiness?.ready===false);
      if(constraints.evidencePolicy?.mode==='strict'&&blocked.length){empty.append(node('p',blocked.length+' candidates need attributable evidence before they can qualify. Changing weights will not clear these requirements.','operation-state'),button('Resolve evidence requirements',()=>assuranceTools.openReadiness(blocked[0].model.id),'button primary compact'));}
      const options = sharedLocked?[]:relaxationOptions(analysis, constraints).slice(0, 3);
      if (options.length) {
        const choices = node('div', undefined, 'relaxation-options'); choices.append(node('h3','Possible adjustments'));
        const labels = {budget:v=>`Raise monthly budget to ${money(v)}`,minQuality:v=>`Lower minimum quality to ${number(v)} / 100`,maxLatency:v=>`Allow response time of ${seconds(v)}`,requiredContext:v=>`Reduce required context to ${number(v)} tokens`,requiresOpenWeights:()=> 'Allow closed-weight models'};
        for (const option of options) { const item = node('div',undefined,'relaxation-option'); item.append(node('strong',option.row.model.name + (option.row.model.demo ? ' · demo' : ''))); const list=node('ul'); for(const change of option.changes) list.append(node('li',change.key==='qualityMinimums'?Object.entries(change.value).map(([k,v])=>`${k.replaceAll('_',' ')} minimum ${number(v.min)}`).join('; '):labels[change.key]?labels[change.key](change.value):String(change.key))); item.append(list,button('Apply these changes',()=>{ writeInputs(option.next,workload); $('scenario').value='custom'; inspectionActive=false; analyze(); },'button secondary compact')); choices.append(item); }
        empty.append(choices,node('p','Options are ordered by fewest limits changed, then monthly cost. Changes are only applied when you choose them.','field-hint'));
      } else empty.append(node('p','Add missing quality, pricing or speed evidence before we can suggest a verified adjustment.','field-hint'));
      empty.append(button('Review all constraint gaps', () => { $('rejected-details').open = true; $('rejected-details').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 'text-button'));
    } else empty.append(button('Browse real models', browseRealModels, 'button primary'),button('Add custom model',()=>editModel(),'button secondary'),button('Load example models',()=>$('restore-demos').click()));
    if(!sharedLocked)empty.prepend(button('Find a validation shortlist',()=>decisionLoopTools.open(models.some(m=>!m.demo)?'workspace':'catalog'),'button primary compact'));host.append(empty); if(showInspection) host.append(renderInspected(inspected, winner));
    $('recommendation-note').textContent = 'A model outside your hard limits will never be presented as a fit.'; return;
  }
  if (showInspection) {
    host.append(renderInspected(inspected, winner));
    const top=node('div',undefined,'top-fit-summary'); top.append(node('span','TOP RANKED · RECOMMENDATION','eyebrow'),node('h3',winner.model.name+(winner.model.demo?' · demo':'')),node('p',`${money(winner.monthlyCost)} / mo · ${number(rowQuality(winner))} quality · ${seconds(winner.estimatedLatency)} response`),button('View recommendation ↗',followRecommendation,'button secondary compact')); host.append(top);
    $('recommendation-note').textContent = 'You are inspecting a selected candidate, not changing the ranking. Hard limits still apply.'; return;
  }
  const main = node('div', undefined, 'recommendation-main');
  const badge = node('span', undefined, 'recommendation-label'); badge.append(icon('check', true), node('span', winner.model.demo ? 'DEMO RECOMMENDATION' : 'RECOMMENDED')); main.append(badge);
  const title = node('h2', undefined, 'recommendation-title'); title.append(document.createTextNode(winner.model.name), node('span', ' fits.', 'light-fit')); main.append(title, node('p', winner.model.demo ? 'Fictional example · invented metrics' : winner.model.source_note ? 'Based on your model evidence' : (winner.model.provider || 'Your candidate'), 'recommendation-subtitle'));
  if (winner.model.demo && isModifiedDemo(winner.model,SAMPLE_MODELS)) main.append(demoTag(winner.model));
  main.append(recommendationMetrics(winner), evidenceCard(winner.model));
  const copy = winner.monthlyCost < constraints.budget ? 'Meets every hard limit with room in your budget, using the supplied evidence.' : 'Meets every hard limit at your monthly budget, using the supplied evidence.'; main.append(node('p', copy, 'recommendation-copy'));
  main.append(node('p', `Rank #1 · Weighted fit ${number(winner.weightedScore*100)}/100`, 'field-hint'));
  const action = button('', () => winner.model.demo ? browseRealModels() : testModel(winner.model), 'button primary recommendation-action'); action.append(icon(winner.model.demo ? 'search' : 'play'), node('span', winner.model.demo ? 'Browse real models' : guestMode ? 'Open Playground · check live access' : 'Test in Playground')); main.append(action, decisionActions(winner));
  if (models.some(model=>model.demo)) main.append(button('Replace demos with real models ↗', replaceDemoModels, 'text-button replace-demos-action'));
  const headroom = node('div', undefined, 'budget-headroom'), labels = node('div', undefined, 'headroom-labels'), track = node('div', undefined, 'budget-track'), fill = node('span');
  labels.append(node('span', money(winner.monthlyCost) + ' estimated'), node('span', money(Math.max(0, constraints.budget - winner.monthlyCost)) + ' remaining')); fill.style.width = Math.min(100, winner.monthlyCost / constraints.budget * 100) + '%'; track.append(fill); headroom.append(labels, track); main.append(headroom); host.append(main);
  const alternatives = node('section', undefined, 'alternatives'); alternatives.append(node('h3', 'Other tradeoffs'));
  const others = analysis.rankedModels.filter(row => row.model.id !== winner.model.id);
  const options = [];
  const cheap = [...others].filter(row => row.monthlyCost < winner.monthlyCost).sort((a, b) => a.monthlyCost - b.monthlyCost)[0];
  const high = [...others].filter(row => rowQuality(row) > rowQuality(winner)).sort((a, b) => rowQuality(b) - rowQuality(a))[0];
  if (cheap) options.push([cheap, 'Lower cost']); if (high && high !== cheap) options.push([high, 'Higher quality']);
  if (options.length < 2) for (const row of others) { if (!options.some(([item]) => item === row)) options.push([row, row.estimatedLatency < winner.estimatedLatency ? 'Faster response' : 'Another fit']); if (options.length === 2) break; }
  for (const [row, why] of options) {
    const control = button('', () => selectModel(row.model.id), 'alternative-item'); const name = node('span', undefined, 'alternative-title'); name.append(node('strong', row.model.name + (row.model.demo ? ' (demo)' : '')), document.createTextNode(' — ' + why)); control.append(name, node('span', `${money(row.monthlyCost)} / mo · ${number(rowQuality(row))} quality · ${seconds(row.estimatedLatency)} response`, 'alternative-meta')); alternatives.append(control);
  }
  if (!options.length) {
    alternatives.append(node('p', 'This is the only model that meets every limit.', 'field-hint'));
    const suggestion = relaxationOptions(analysis, constraints)[0];
    if (suggestion) {
      const labels = {budget:v=>`budget to ${money(v)}`,minQuality:v=>`minimum quality to ${number(v)}`,maxLatency:v=>`response limit to ${seconds(v)}`,requiredContext:v=>`required context to ${number(v)} tokens`,requiresOpenWeights:()=> 'the open-weights requirement'};
      const summary = suggestion.changes.map(change=>change.key==='qualityMinimums'?Object.entries(change.value).map(([k,v])=>`${k.replaceAll('_',' ')} minimum ${number(v.min)}`).join('; '):labels[change.key]?labels[change.key](change.value):String(change.key)).join(' and ');
      const hint = node('div',undefined,'single-fit-tip'); hint.append(node('strong','Want more options?'),node('p',`If those limits are flexible, adjust ${summary} to also qualify ${suggestion.row.model.name}${suggestion.row.model.demo?' (demo)':''}.`),button('Review constraint gaps ↗',()=>{ $('rejected-details').open=true; $('rejected-details').scrollIntoView({behavior:'smooth',block:'nearest'}); },'text-button')); alternatives.append(hint);
    } else if (analysis.unknownModels.length) alternatives.append(node('p','Add missing evidence for other models to see more options.','field-hint'));
    else alternatives.append(button('Browse more real models ↗',browseRealModels,'text-button'));
  }
  host.append(alternatives);
  $('recommendation-note').textContent = winner.model.demo ? 'Fictional model, invented prices and performance. Do not use this recommendation for production.' : 'Estimates from supplied evidence. Validate the choice on your own workload.';
}
function recommendationMetrics(row) {
  const metrics=node('div',undefined,'recommendation-metrics'), cost=node('div',undefined,'money'), price=node('strong'); price.append(document.createTextNode(money(row.monthlyCost)),node('small',' / mo'));cost.append(price);
  const quality=node('div');quality.append(node('strong',number(rowQuality(row))),node('span',row.estimateBasis==='confidence_bounds'?'quality lower bound':'quality'));const latency=node('div');latency.append(node('strong',seconds(row.estimatedLatency)),node('span',row.estimateBasis==='confidence_bounds'?'response upper bound':'response'));metrics.append(cost,quality,latency);return metrics;
}
function renderInspected(row, winner) {
  const panel=node('section',undefined,'inspection-main');panel.append(node('span','INSPECTING CANDIDATE','eyebrow'),node('h2',row.model.name,'recommendation-title'),fitTag(row));
  if(row.model.demo) panel.append(demoTag(row.model));panel.append(recommendationMetrics(row),evidenceCard(row.model),decisionActions(row));
  panel.append(node('p',row.qualified?`Meets your hard limits · Rank #${analysis.rankedModels.findIndex(r=>r.model.id===row.model.id)+1}`:row.unknownFields.length?'Incomplete evidence — cannot qualify yet.':'Outside your hard limits — not recommended.','recommendation-copy'));
  if(!row.qualified){const list=node('ul',undefined,'inspection-reasons');for(const explanation of row.explanations)list.append(node('li',explanation));panel.append(list);}
  panel.append(button('Attach or inspect evidence',()=>workbenchTools.openEvidence(row.model),'button secondary compact'));if(!winner)panel.append(button('Clear selection',followRecommendation,'text-button'));return panel;
}

function allModels() { const merged = new Map(catalog.map(model => [model.id, model])); models.forEach(model => merged.set(model.id, model)); return [...merged.values()]; }
function getComparisonModels() { return [...comparison].map(id => allModels().find(model => model.id === id)).filter(Boolean); }
function onCatalog(rows, meta={}) {
  if(sharedLocked){catalog=rows.filter(m=>m&&!validateModel(m,{allowUnknown:true}).length);$('catalog-status').textContent='Live listings loaded separately. The shared decision evidence is frozen.';if(currentView==='compare')renderCompare();return;}
  catalog = rows.filter(model=>model && !validateModel(model,{allowUnknown:true}).length);
  lastCatalogMeta={fetched_at:meta.fetched_at||null,stale:!!meta.stale,count:rows.length,source:meta.source_url||"https://openrouter.ai/api/v1/models",snapshot_sha256:meta.raw_response_sha256||meta.snapshot_sha256||meta.catalog_sha256||null,snapshot_id:meta.snapshot_id||null};
  const byId=new Map(catalog.map(m=>[m.id,m]));
  // Refresh observed catalog prices while preserving manually edited pricing and quality evidence.
  for (const m of models) { const listing=byId.get(m.id); if(!listing || m.demo || m.pricing_override || !m.pricing_source)continue;
    for (const key of PRICE_KEYS) m[key]=listing[key]??null;
    for(const key of ['pricing_source','pricing_source_url','observed_at','source_note','catalog_metadata','input_modalities','output_modalities','free_to_run','executable','currency','provider_record_sha256','canonical_slug','catalog_version','catalog_sha256','catalog_snapshot_id','expiration_date','lifecycle_status','last_seen','raw_pricing','pricing_scope'])if(listing[key]!==undefined)m[key]=listing[key];
  }
  $('catalog-status').textContent = `${catalog.length.toLocaleString()} public listings · ${meta.stale?'stale snapshot · ':''}${meta.fetched_at?'Observed '+meta.fetched_at:'timestamp unavailable'}. Exact upstream IDs/names · USD · availability not tested.`;
  analyze(); if(currentView==='compare')renderCompare();
}
function toggleComparison(model) {
  if(sharedLocked)return toast('Unlock the snapshot before changing its candidate set.');
  if (comparison.has(model.id)) comparison.delete(model.id);
  else {
    if (comparison.size >= 6) return toast('Six models are selected. Remove one before adding another.');
    if (!models.some(item => item.id === model.id)) {
      if (models.length >= 5000) return toast('Your workspace contains 5000 models. Remove one before importing another.');
      models.push({ ...model, demo: false, source_note: model.source_note || 'Public registry listing. Quality and speed are not provided.' });
    }
    comparison.add(model.id);
  }
  analyze();
}
function renderCatalog() {
  const host = $('catalog-list'); host.replaceChildren();
  const q = $('model-search').value.trim().toLowerCase();
  const signature=catalogFilter+'|'+q;if(signature!==catalogSignature){catalogVisible=75;catalogSignature=signature;}const list = matchingCatalog(q); const workspaceIds=new Set(models.map(m=>m.id));$('catalog-import-matches').disabled=sharedLocked||!list.some(m=>!m.demo&&!workspaceIds.has(m.id));
  if (!list.length) { const empty = node('div', undefined, 'empty-state'); empty.append(node('strong', q ? 'No matching models' : 'Discover real models'), node('p', q ? 'Try a shorter name or another provider.' : 'Load the public catalog to browse model providers and current listings.')); if (!q) empty.append(button('Load public catalog', loadCatalog, 'button secondary'));if(catalogFilter==='evidence')empty.append(button('Find public evidence',()=>{navigate('select');decisionLoopTools.open('catalog');},'button secondary compact'),button('Show all listings',()=>{catalogFilter='all';updateCatalogFilter();renderCatalog();},'text-button')); host.append(empty); return; }
  for (const model of list.slice(0, catalogVisible)) {
    const control = button('', () => toggleComparison(model), 'catalog-item' + (comparison.has(model.id) ? ' selected' : '')); control.setAttribute('aria-pressed', String(comparison.has(model.id))); control.dataset.modelId = model.id;
    const check = node('span', comparison.has(model.id) ? '✓' : '', 'catalog-check'), content = node('span'); const identity=publishedIdentities.get(model.id);if(!model.demo)content.append(node('small',identity?(identity.historical?(identity.checkpoints.size>1?'Multiple published configurations':'Published checkpoint association'):'Published feed association'):'Catalog listing only · identity unverified','catalog-evidence-tag'));content.append(node('strong', identity?.historical&&identity.checkpoints.size===1?identity.name:model.name), node('small', model.demo ? 'Fictional demo · ' + (model.provider || 'Example') : (model.provider?model.provider+' · ':'')+model.id));if(identity?.historical&&identity.checkpoints.size===1&&identity.name!==model.name)content.append(node('small','Upstream label: '+model.name)); control.append(check, content, node('span', model.demo ? demoLabel(model) : model.free_to_run ? 'Free' : 'Listed', 'catalog-badge')); host.append(control);
  }
  if(list.length>catalogVisible)host.append(button(`Load next ${Math.min(75,list.length-catalogVisible)} · ${catalogVisible} of ${list.length}`,()=>{catalogVisible+=75;renderCatalog();},'button secondary compact catalog-load-more'));else host.append(node('p',`${list.length} matching listings · exact upstream IDs`,'field-hint'));
}
function renderCompare() { $('compare-count').textContent = String(comparison.size); $('comparison-count').textContent = `${comparison.size} / 6 selected`; renderCatalog(); renderComparisonTable(); }
function renderComparisonTable() {
  const selected = getComparisonModels(), chips = $('comparison-chips'); chips.replaceChildren();
  selected.forEach(model => { const chip = node('span', undefined, 'selection-chip'); const remove = button('×', () => toggleComparison(model), ''); remove.setAttribute('aria-label', 'Remove ' + model.name + ' from comparison'); chip.append(node('span', model.name), remove); chips.append(chip); });
  $('compare-test').disabled = selected.length === 0;
  const host = $('comparison-content'); host.replaceChildren();
  if (selected.length < 2) { const empty = node('div', undefined, 'empty-state compare-empty'); empty.append(icon('sliders'), node('h3', selected.length ? 'Add one more model' : 'Your comparison starts here'), node('p', 'Select 2–6 models from your library to see cost, quality, speed, context and constraint fit side by side.')); const actions=node('div',undefined,'empty-actions'); actions.append(button('Browse public models',browseRealModels,'button primary'),button('Add custom model',()=>editModel(),'button secondary')); const examples=models.filter(m=>!comparison.has(m.id)); if(examples.length>=2-selected.length) actions.append(button('Select ' + (2-selected.length) + ' from workspace',()=>{for(const m of examples.slice(0,2-selected.length)) comparison.add(m.id);analyze();},'text-button')); empty.append(actions);host.append(empty);return; }
  if (!analysis?.success) { host.append(node('div', 'Correct the calculator inputs in Select to calculate comparison estimates.', 'empty-state')); return; }
  const evaluation = runCalculator(selected, constraints, workload, weights), rows = evaluation.success ? evaluation.evaluatedModels : [];
  const wrap = node('div', undefined, 'comparison-table-wrapper'), table = node('table', undefined, 'comparison-table'), head = node('thead'), header = node('tr'); header.append(node('th', 'Your workload'));
  selected.forEach(model => { const th = node('th'); th.scope = 'col'; th.append(node('span', model.name), node('small', model.demo ? (isModifiedDemo(model,SAMPLE_MODELS) ? 'Modified fictional demo' : 'Fictional demo') : model.provider || 'Your model')); header.append(th); }); head.append(header); table.append(head);
  const body = node('tbody');
  const attributes = [
    ['Monthly estimate', row => money(row.monthlyCost)],
    ['Quality / 100', row => number(rowQuality(row))],
    ['Response estimate', row => seconds(row.estimatedLatency)],
    ['Context window', row => finite(row.model.context_window) ? number(row.model.context_window) + ' tokens' : 'Unknown'],
    ['Input / 1M tokens', row => money(row.model.input_price_per_million)],
    ['Output / 1M tokens', row => money(row.model.output_price_per_million)],
    ['First-token time', row => finite(row.model.ttft_ms) ? number(row.model.ttft_ms) + ' ms' : 'Unknown'],
    ['Generation speed', row => finite(row.model.output_tokens_per_second) ? number(row.model.output_tokens_per_second) + ' tokens / s' : 'Unknown'],
    ['Open weights', row => row.model.open_weights === true ? 'Yes' : row.model.open_weights === false ? 'No' : 'Unknown'],
    ['Fits your constraints', row => fitTag(row)],
    ['Weighted fit / 100', row => row.qualified && finite(row.weightedScore) ? number(row.weightedScore * 100) : 'Not ranked'],
    ['Quality evidence',row=>qualityDescription(row.model)],['Latency evidence',row=>latencyDescription(row.model)],['Price source / date',row=>priceDescription(row.model)],['Cached read / 1M',row=>money(row.model.cached_read_price_per_million)],['Cached write / 1M',row=>money(row.model.cached_write_price_per_million)],['Input modalities',row=>(Array.isArray(row.model.input_modalities)?row.model.input_modalities:[]).join(', ')||'Unknown'],['Output modalities',row=>(Array.isArray(row.model.output_modalities)?row.model.output_modalities:[]).join(', ')||'Unknown'],['Max output tokens',row=>number(row.model.catalog_metadata?.max_completion_tokens)],['Rate limits / region / residency',row=>[row.model.rate_limits?'Supplied limits '+JSON.stringify(row.model.rate_limits):'Rate limits unknown',row.model.pricing_region||'Region unknown',row.model.governance?.data_residency||'Residency unknown'].join(' · ')],['Evidence', row => evidenceCard(row.model)]
  ];
  for (const [label, getter] of attributes) { const tr = node('tr'); const th = node('th', label); th.scope = 'row'; tr.append(th); for (const row of rows) { const td = node('td'); const value = getter(row); typeof value === 'string' ? td.textContent = value : td.append(value); tr.append(td); } body.append(tr); }
  const actions = node('tr'); actions.append(node('th', 'Actions')); for (const model of selected) { const td = node('td'), buttons = node('div', undefined, 'table-actions'); buttons.append(button('Inspect evidence ↗', () => workbenchTools.openEvidence(model)), button('Inspect ↗', () => { selectModel(model.id); navigate('select'); })); if (!model.demo && model.free_to_run) buttons.append(button('Test live ↗', () => testModel(model))); td.append(buttons); actions.append(td); } body.append(actions); table.append(body); wrap.append(table); host.append(wrap);
}
async function loadCatalog() { const control = $('catalog-refresh'); control.disabled = true;control.classList.add('is-loading');control.setAttribute('aria-busy','true'); $('catalog-status').textContent = 'Loading public model listings…'; try { const rows = await lab.refreshCatalog(); if (rows === null) $('catalog-status').textContent = catalog.length ? 'Refresh failed. Showing the last loaded catalog. Check the backend status in Playground.' : 'Catalog unavailable. Open Playground for the connection status, or start your FastAPI backend on port 8000.'; else if (catalog.length) { catalogFilter = publishedIdentities.size?'evidence':'all'; updateCatalogFilter(); renderCatalog(); } else $('catalog-status').textContent = 'The public catalog returned no models. Try refreshing later.'; } catch (error) { $('catalog-status').textContent = error.message || 'Cannot load the catalog. Check your backend connection.'; } finally { control.disabled = false;control.classList.remove('is-loading');control.removeAttribute('aria-busy'); } }
function updateDemoNotice() {
  const demos = models.filter(model => model.demo).length;
  const hasDemos = demos > 0;
  $('data-notice').lastElementChild.textContent = !models.length ? 'No models yet' : demos === models.length ? 'Fictional practice data' : hasDemos ? 'Real decision · demos excluded' : 'Your model evidence';
  $('demo-title').textContent = hasDemos ? `${demos} fictional demo model${demos === 1 ? '' : 's'} in your workspace` : models.length ? 'Your model workspace' : 'Start with real model listings';
  $('demo-description').textContent = hasDemos ? 'Atlas, Nova, Arc and Sage are fictional examples with invented metrics. Edit a demo to experiment, or remove examples and add real listings. Demo results are not real benchmarks.' : 'Search or import public listings, then add comparable quality and speed evidence. No sample metrics are substituted. ' + (catalog.length ? `${catalog.length} public listings available${lastCatalogMeta.fetched_at?' · observed '+lastCatalogMeta.fetched_at.slice(0,16).replace('T',' ')+' UTC':''}${lastCatalogMeta.stale?' (stale)':''}.` : 'Catalog can be loaded without sign-in.');
  if(hasDemos&&demos<models.length)$('demo-description').textContent+=' Fictional examples are excluded from the decision when real candidates exist.';
  $('remove-demos').hidden = !hasDemos;
  $('restore-demos').textContent='Load example models';
  $('replace-demo-confirm').disabled = !models.some(model=>!model.demo);
  if (!hasDemos) $('replace-demo-flow').hidden=true;
  $('restore-demos').hidden = SAMPLE_MODELS.every(sample => models.some(model => model.id === sample.id));
}
function browseRealModels() { navigate('compare'); $('model-search').value = ''; if (catalog.length) { catalogFilter = publishedIdentities.size?'evidence':'all'; updateCatalogFilter(); renderCatalog(); } else loadCatalog(); $('model-search').focus(); }
$('browse-real').onclick = browseRealModels;
function replaceDemoModels() { $('replace-demo-flow').hidden=false; browseRealModels(); }
function removeDemoModels() {
  const ids = new Set(models.filter(model => model.demo).map(model => model.id));
  demoOptIn=false; models = models.filter(model => !ids.has(model.id)); shortlist=new Set([...shortlist].filter(id=>!ids.has(id))); comparison = new Set([...comparison].filter(id => !ids.has(id))); if (ids.has(selectedId)) selectedId = null;
  $('replace-demo-flow').hidden=true; analyze(); toast('Fictional demo models removed. Your real and custom models are unchanged.');
}
$('remove-demos').onclick = removeDemoModels;
$('replace-demo-confirm').onclick = () => { if (models.some(model=>!model.demo)) removeDemoModels(); };
$('replace-demo-cancel').onclick = () => { $('replace-demo-flow').hidden=true; };
$('restore-demos').onclick = () => {
  const missing = SAMPLE_MODELS.filter(sample => !models.some(model => model.id === sample.id));
  if (models.length + missing.length > 5000) return toast('Your workspace is full. Remove a model before restoring examples.');
  if(!models.some(m=>!m.demo))scienceTools.writeMethod(undefined);
  demoOptIn=true; models.push(...structuredClone(missing));
  if (!comparison.size) comparison = new Set(models.filter(model => model.demo).slice(0, 2).map(model => model.id));
  analyze(); toast(models.some(m=>!m.demo)?'Fictional examples loaded for comparison; real decision remains evidence-first.':'Fictional practice models loaded. All metrics are invented.');
};
$('catalog-refresh').onclick = loadCatalog;
$('model-search').addEventListener('input', renderCatalog);
function updateCatalogFilter() { document.querySelectorAll('[data-catalog-filter]').forEach(control => { const active = control.dataset.catalogFilter === catalogFilter; control.classList.toggle('active', active); control.setAttribute('aria-pressed', String(active)); }); }
document.querySelectorAll('[data-catalog-filter]').forEach(control => control.onclick = () => { catalogFilter = control.dataset.catalogFilter; updateCatalogFilter(); renderCatalog(); });
$('search-shortcut').onclick = () => { navigate('compare'); $('model-search').focus(); };
document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (document.querySelector('dialog[open]')) return; navigate('compare'); $('model-search').focus(); } });
async function testModel(model) { navigate('playground'); await lab.openWithModel(model); }
$('compare-test').onclick = async () => { navigate('playground'); await lab.useComparisonSelection(); };

const formModelKeys = { 'model-input-price': 'input_price_per_million', 'model-output-price': 'output_price_per_million', 'model-quality': 'quality_score', 'model-ttft': 'ttft_ms', 'model-speed': 'output_tokens_per_second', 'model-context': 'context_window', 'model-cache-read':'cached_read_price_per_million','model-cache-write':'cached_write_price_per_million','model-batch-input':'batch_input_price_per_million','model-batch-output':'batch_output_price_per_million','model-request-fee':'request_price_usd' };
function editModel(model = null) {
  if(sharedLocked)return toast('Unlock the snapshot to edit evidence.');
  $('model-form').reset(); $('model-demo-warning').hidden = !model?.demo; $('model-form-error').hidden = true; $('model-edit-id').value = model?.id || ''; $('model-dialog-title').textContent = model ? 'Edit model evidence' : 'Add a model';
  $('model-name').value = model?.name || ''; $('model-provider').value = model?.provider || ''; $('model-source').value = model?.source_note || '';
  for (const [id, key] of Object.entries(formModelKeys)) $(id).value = finite(model?.[key]) ? model[key] : '';
  const ev=model?.quality_evidence||{}; for(const [key,id] of Object.entries(QUALITY_FIELDS)) $(id).value=ev[key]??''; $('model-quality-kind').value=ev.kind||'user_estimate'; $('model-latency-source').value=model?.latency_source||'';
  $('model-open').value = typeof model?.open_weights === 'boolean' ? String(model.open_weights) : '';
  $('model-remove')?.remove();
  if (model) { const remove = button('Remove model', () => { models = models.filter(item => item.id !== model.id); comparison.delete(model.id); shortlist.delete(model.id); if (selectedId === model.id) selectedId = null; $('model-dialog').close(); analyze(); toast(model.name + ' removed from this workspace.'); }, 'text-button model-remove'); remove.id = 'model-remove'; $('model-form').querySelector('.modal-actions').prepend(remove); }
  researchTools?.loadModel(model);openDialog('model-dialog');
}
$('add-model').onclick = () => editModel(); $('compare-add-model').onclick = () => editModel();
$('model-form').addEventListener('submit', event => {
  event.preventDefault();if(sharedLocked)return toast('Unlock the snapshot first.');
  const old = models.find(model => model.id === $('model-edit-id').value) || allModels().find(model => model.id === $('model-edit-id').value);
  if (!old && models.length >= 5000) { $('model-form-error').textContent = 'Your workspace can hold up to 5000 models. Remove one before adding another.'; $('model-form-error').hidden = false; return; }
  const model = { ...old, id: old?.id || 'custom/' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)), name: $('model-name').value.trim(), provider: $('model-provider').value.trim() || 'Custom', demo: old?.demo === true, source_note: $('model-source').value.trim() || (old?.demo ? 'Edited fictional sample' : 'User-supplied estimates') };
  for (const [id, key] of Object.entries(formModelKeys)) model[key] = $(id).value === '' ? null : $(id).valueAsNumber;
  model.quality_evidence = {...old?.quality_evidence,kind:$('model-quality-kind').value,...Object.fromEntries(Object.entries(QUALITY_FIELDS).map(([key,id])=>[key,['n','ci_low','ci_high','confidence_level'].includes(key)?($(id).value===''?null:$(id).valueAsNumber):$(id).value.trim()]))};
  model.latency_source=$('model-latency-source').value.trim();
  if(old && old.quality_score!==model.quality_score && ['scale','source','method','date'].every(k=>(old.quality_evidence?.[k]||'')===(model.quality_evidence?.[k]||''))) { model.quality_evidence={kind:'user_estimate',scale:old.quality_evidence?.scale||'',source:'Manual score override',method:'User override; not a measured benchmark',date:new Date().toISOString().slice(0,10)}; }
  if(old?.pricing_source && PRICE_KEYS.some(key=>(old[key]??null)!==(model[key]??null))) {model.pricing_override=true; model.pricing_override_at=new Date().toISOString();}
  model.open_weights = $('model-open').value === '' ? null : $('model-open').value === 'true';
  try{researchTools?.saveModel(model);if(model.quality_dimensions?.overall&&(!old||model.quality_score!==old.quality_score||JSON.stringify(model.quality_evidence)!==JSON.stringify(old.quality_evidence)))model.quality_dimensions.overall={score:model.quality_score,evidence:model.quality_evidence};}catch(error){$('model-form-error').textContent=error.message;$('model-form-error').hidden=false;return;}
  const errors = validateModel(model, { allowUnknown: true }); const e=model.quality_evidence; if((e.ci_low!==null||e.ci_high!==null)&&(!finite(e.ci_low)||!finite(e.ci_high)||e.ci_low<0||e.ci_high>100||e.ci_low>e.ci_high||!e.ci_method))errors.push('Provide both ordered interval bounds and the interval method.'); if(e.n!==null&&(!Number.isSafeInteger(e.n)||e.n<=0))errors.push('Case count must be a positive integer.');
  if (errors.length) { $('model-form-error').textContent = errors.join(' '); $('model-form-error').hidden = false; return; }
  const index = models.findIndex(item => item.id === model.id); if(!model.demo && (old?.quality_score??null)!==(model.quality_score??null)){qualityHistory.push({id:model.id,before:old?.quality_score??null,after:model.quality_score??null,scale:model.quality_evidence?.scale||'',date:new Date().toISOString()});qualityHistory=qualityHistory.slice(-150);} if (index < 0) {if(models.length>=5000){$('model-form-error').textContent='Workspace limit reached (5000). Remove a model first.';$('model-form-error').hidden=false;return;}models.push(model);} else models[index] = model;
  selectedId = model.id; inspectionActive = true; $('model-dialog').close(); analyze(); toast(model.name + ' saved to your workspace.');
});

function getEvidence() {
  if (!analysis?.success) throw Error('Correct the calculator inputs in Select first.');
  const candidates = analysis.evaluatedModels.filter(row => row.unknownFields.length === 0 && (!constraints.requiresOpenWeights || typeof row.model.open_weights === 'boolean')).map(row => ({ id: row.model.id, name: row.model.name, provider: row.model.provider || 'Custom', demo: row.model.demo === true, cost: row.monthlyCost, quality: rowQuality(row), latency: row.estimatedLatency, context: row.model.context_window, open_weights: row.model.open_weights ?? null }));
  return { candidates, budget: constraints.budget, min_quality: constraints.minQuality, max_latency: constraints.maxLatency, required_context: constraints.requiredContext, requires_open_weights: constraints.requiresOpenWeights, weights: { ...weights }, use_ai: false };
}
function download(filename, content, type) { const url = URL.createObjectURL(new Blob([content], { type })); const link = node('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
$('export-json').onclick = async () => { if (!analysis?.success) return; try { const envelope=await reviewTools.build(); download('constraint-decision-'+envelope.sha256.slice(0,12)+'.json', JSON.stringify(envelope,null,2), 'application/json'); $('export-dialog').close(); } catch(error) { toast(error.message||'Unable to export the decision.'); } };
function csvCell(value) { let text = value === null || value === undefined ? '' : String(value); if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; }
$('export-csv').onclick = () => { if (!analysis?.success) return; const rows = [['Model', 'Provider', 'Monthly cost USD', 'Quality', 'Estimated response seconds', 'Context tokens', 'Qualified', 'Missing metrics', 'Failed constraints', 'Evidence type', 'Quality source / method / date', 'Latency evidence', 'Pricing provenance', 'Weighted fit / 100', 'Cost components JSON','Estimate basis','Quality point estimate','Latency point estimate']]; analysis.evaluatedModels.forEach(row => rows.push([row.model.name, row.model.provider, row.monthlyCost, rowQuality(row), row.estimatedLatency, row.model.context_window, row.qualified, row.unknownFields.join('; '), row.failedConstraints.join('; '), row.model.demo ? 'Illustrative example' : 'Supplied evidence', qualityDescription(row.model), latencyDescription(row.model), priceDescription(row.model), row.weightedScore===null?'':row.weightedScore*100, JSON.stringify(row.costBreakdown),row.estimateBasis||'point_estimates',row.pointEstimates?.quality??rowQuality(row),row.pointEstimates?.latency??row.estimatedLatency])); download('constraint-results.csv', '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8'); $('export-dialog').close(); };

$('constraints-toggle').onclick = () => { const collapsed = document.body.classList.toggle('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded', String(!collapsed)); };
if (matchMedia('(max-width: 760px)').matches) { document.body.classList.add('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded', 'false'); }
$('constraints-toggle').addEventListener('click',()=>{$('constraints-toggle-text').textContent=document.body.classList.contains('constraints-collapsed')?'Edit constraints':'Hide constraints';});
$('constraints-toggle-text').textContent=document.body.classList.contains('constraints-collapsed')?'Edit constraints':'Hide constraints';
let pointerFrame = null;
$('recommendation-panel').addEventListener('pointermove', event => { if (!matchMedia('(hover: hover)').matches || document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches || pointerFrame !== null) return; pointerFrame = requestAnimationFrame(() => { const panel = $('recommendation-panel'), r = panel.getBoundingClientRect(); panel.style.setProperty('--pointer-x', event.clientX - r.left + 'px'); panel.style.setProperty('--pointer-y', event.clientY - r.top + 'px'); pointerFrame = null; }); });

initializeResearch();
analyze();
lab = initLab({ guestMode, getApiBase: () => apiBase, getEvidence, getComparisonModels, onCatalog, onToast: toast, onBenchmarkEvidence: reviewBenchmarkEvidence,onNavigate:navigate,onLatencyEvidence:applyLatencyEvidence });
updateCatalogFilter();
readShared().then(()=>{navigate(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'select');if(!sharedLocked&&!models.some(m=>!m.demo)&&!demoOptIn&&currentView==='select')decisionLoopTools.discover();else if(!catalog.length&&!models.some(m=>!m.demo)&&!sharedLocked)loadCatalog();});


function reviewBenchmarkEvidence(row, data) {
  const listed = allModels().find(m => m.id === row.model) || lab.getCatalog().find(m => m.id === row.model);
  const expected = row.model.replace(/:free$/, '');
  if (!listed || row.model === 'openrouter/free' || !row.eligible_for_ranking || !row.effective_models?.length || row.effective_models.some(id => id.replace(/:free$/, '') !== expected)) {
    toast('This run did not establish evidence for one fixed listed model. Choose a fixed endpoint and complete its benchmark.'); return;
  }
  const summary=evaluationEvidenceSummary(data,row.model);
  if(!summary.can_apply){toast('Every case needs a valid recorded grade before applying evidence. Review failed or missing answers first.');return;}
  const measuredDate=summary.date,grading=benchmarkGradingMethod(row,data);
  const note=`Benchmark ${data.dataset_name||'golden set'}; ${summary.completed}/${summary.expected} cases; ${measuredDate||'measurement date unknown'}; ${grading.label}${grading.judges.length?'; judge: '+grading.judges.join(', '):''}. ${grading.note}`;
  const ev={kind:grading.kind,scale:(data.dataset_id||data.dataset_name||'golden-set')+':v'+(data.dataset_version||1)+' / '+grading.label,source:summary.source,method:note,date:measuredDate,n:summary.n,model_id:summary.model_id,measurement_observed_at:summary.measurement_observed_at,dataset_id:summary.dataset_id,dataset_version:summary.dataset_version,dataset_sha256:summary.dataset_sha256,run_id:summary.run_id,grading:grading.kind,metric:grading.kind==='exact_match'?'binary pass rate':'mean case grade',judge_model:grading.judges.slice().sort().join(',')||null,protocol_version:'golden-set-v1',contamination_notes:'Training-set overlap is not independently verified.',ci_low:summary.ci_low,ci_high:summary.ci_high,ci_method:summary.ci_method,confidence_level:summary.confidence_level,source_verified:false};
  const measured=row.latency_measurements;let observed={};
  if(measured&&finite(measured.mean_seconds)&&measured.mean_seconds>0&&Number.isInteger(measured.n)&&measured.n>0&&finite(measured.mean_output_tokens)&&measured.mean_output_tokens>0){observed={latency_mode:'observed_workload',latency_measurements:measured,latency_evidence:{kind:'observed_workload',mean_response_seconds:measured.mean_seconds,n:measured.n,source:data.run_id||data.dataset_id||data.dataset_name||'User benchmark',date:summary.date,model_id:row.model,measurement_observed_at:summary.measurement_observed_at,conditions:JSON.stringify(measured.conditions||{}),workload_scope:{avgResponseTokens:Math.max(1,Math.round(measured.mean_output_tokens)),promptP50Tokens:finite(measured.p50_input_tokens)?Math.round(measured.p50_input_tokens):null,promptP95Tokens:finite(measured.p95_input_tokens)?Math.round(measured.p95_input_tokens):null,peakQps:0,concurrentUsers:0}}};}
  const evidenceModel={...listed,quality_evidence:ev,quality_score:summary.mean_quality,quality_dimensions:{...listed.quality_dimensions,overall:{score:summary.mean_quality,evidence:ev}},source_note:note.slice(0,400)};
  let dialog=$('benchmark-evidence-review');if(!dialog){dialog=node('dialog',undefined,'modal');dialog.id='benchmark-evidence-review';dialog.setAttribute('aria-labelledby','benchmark-evidence-heading');document.body.append(dialog);}dialog.replaceChildren();
  const head=node('div',undefined,'modal-heading'),title=node('h2','Apply measured evidence');title.id='benchmark-evidence-heading';head.append(title,button('Close',()=>dialog.close(),'button secondary compact'));dialog.append(head,node('p',listed.name+' · '+listed.id,'muted'),node('p',`Quality ${number(summary.mean_quality)} / 100 · ${summary.n}/${summary.expected} completed cases · ${ev.scale}`,'operation-state'),node('p',ev.method,'field-hint'),node('p',finite(ev.ci_low)?`95% interval ${number(ev.ci_low)}–${number(ev.ci_high)}. ${ev.ci_method}`:'No interval is attached unless its method is established. Inspect the evaluation statistics for descriptive and paired uncertainty.','field-hint'));
  const scopeLabel=node('label',undefined,'checkbox-field'),accept=node('input');accept.type='checkbox';accept.id='benchmark-accept-scope';scopeLabel.append(accept,node('span','Also use the observed mean and its exact test workload.'));
  if(observed.latency_mode){dialog.append(node('p',`Observed response mean ${seconds(observed.latency_evidence.mean_response_seconds)} · n=${observed.latency_evidence.n}. This is a bounded test, not peak-load evidence.`,'field-hint'),scopeLabel,node('pre',JSON.stringify(observed.latency_evidence.workload_scope,null,2),'json-preview'));}
  const actions=node('div',undefined,'research-actions');actions.append(button('Apply evidence in Select',()=>{const next=accept.checked?{...evidenceModel,...observed}:evidenceModel;if(!patchEvidence(next))return;const c={...constraints,qualityDimension:'overall',qualityScale:ev.scale};const w=accept.checked?{...workload,...observed.latency_evidence.workload_scope,additionalNetworkMs:0,additionalQueueMs:0,latencyStatistic:'mean'}:{...workload};if(accept.checked){delete w.latencyProfileId;delete w.queueScenario;}writeInputs(c,w);analyze();dialog.close();navigate('select');toast('Benchmark evidence applied. Ranking uses its named scale; other missing evidence stays visible.');},'button primary compact'),button('Advanced evidence editor',()=>{dialog.close();editModel({...evidenceModel,...observed});},'text-button'));dialog.append(actions);dialog.showModal();

}

function applyLatencyEvidence(modelId,profile,probe){
  const model=allModels().find(m=>m.id===modelId)||lab?.getCatalog().find(m=>m.id===modelId);if(!model){toast('Import this exact model before attaching its measurement.');return;}
  const next={...model,latency_mode:'empirical_distribution',latency_profiles:[...(model.latency_profiles||[]).filter(p=>p.id!==profile.id),profile]};
  if(patchEvidence(next)){const {queueScenario,...base}=workload;writeInputs(constraints,{...base,...profile.workload_scope,latencyStatistic:'p95',latencyProfileId:profile.id,additionalNetworkMs:0,additionalQueueMs:0});analyze();navigate('select');toast('Measured P95 attached for the accepted workload. Failed responses and sample size remain visible in Evaluations.');}
}

// V10: additional workflow controls, deliberately using the existing design system.
const releaseStatus = node('p', '', 'lab-status');
const releasePanel = node('section', undefined, 'panel release-panel');
const releaseTitle = node('h2','Workflow intelligence');
const releaseIntro = node('p','Draft requirements, inspect price changes, or test a live two-model route. All inference remains free-only.', 'muted');
const tabs = node('div', undefined, 'release-tools');
const releaseBody = node('div', undefined, 'release-body');
const tools = ['Describe workload','Price history','Live route','Replacement advisor','Public evidence'];
let releaseMode = '', releaseBusy = false;
function releaseNotice(message, error=false) { releaseStatus.textContent=message; releaseStatus.className='lab-status'+(error?' error':''); }
async function releaseApi(path, body) {
  const res = await fetch(apiBase + path, {method:body===undefined?'GET':'POST', headers: body===undefined?{}:{'Content-Type':'application/json'}, body:body===undefined?undefined:JSON.stringify(body)});
  const data = await res.json(); if (!res.ok) throw Error(data.detail?.message || (typeof data.detail==='string'?data.detail:'Backend request failed.')); return data;
}
async function releaseAction(control, operation) {
  if (releaseBusy || lab.hasActiveJob()) { releaseNotice('Finish the current run first.',true); return; }
  releaseBusy=true; const label=control.textContent; control.disabled=true; control.replaceChildren(node('span', '', 'lab-spinner'), node('span','Running…')); releaseNotice('Working…');
  try { await operation(); } catch(error) { releaseNotice(error.message,true); }
  finally { releaseBusy=false; control.disabled=false; control.textContent=label; }
}
function releaseSwitch(mode) {
  if (releaseBusy) return; releaseMode=mode; releaseBody.replaceChildren(); releaseNotice('');
  for (const item of tabs.children) { item.classList.toggle('active', item.textContent===mode); item.setAttribute('aria-pressed',String(item.textContent===mode)); }
  if (guestMode && ['Describe workload','Live route'].includes(mode)) {
    const link=node('a','Sign in to use live AI','guest-lab-link');link.href='/signin';releaseBody.append(node('p','Live AI requires an invited account. You can still use the calculator and routing simulation as a guest.','muted'),link);return;
  }
  if (mode==='Describe workload') {
    const label=node('label','Describe your workload and exact requirements'); const text=node('textarea'); text.className='field'; text.rows=4; text.maxLength=3000; text.placeholder='Example: $100 monthly, 5 second limit, 10 million input tokens per month…'; label.append(text);
    const preview=node('div',undefined,'release-output'); const control=button('Extract draft',()=>releaseAction(control,async()=>{
      if (!text.value.trim()) throw Error('Enter a description first.');
      const result=await releaseApi('/requirements/extract',{description:text.value.trim()}); preview.replaceChildren(node('p',result.note,'muted'));
      const fields=Object.entries(result.draft).filter(([,value])=>value!==null); if (!fields.length) {releaseNotice('No explicit requirements identified.');return;}
      for(const [key,value] of fields) preview.append(node('p',key+': '+String(value)));
      preview.append(button('Apply reviewed draft',()=>{const c={...constraints}, w={...workload}; for(const [key,value] of fields) {if(key in c)c[key]=value; if(key in w)w[key]=value;} const check=runCalculator([],c,w); if(!check.success){releaseNotice(check.errors.join(' '),true);return;} writeInputs(c,w); $('scenario').value='custom'; analyze(); navigate('select'); toast('Reviewed constraints applied.');},'button primary'));
      releaseNotice('Draft extracted. Review every value before applying.');
    }),'button primary'); releaseBody.append(label,control,preview);
  } else if(mode==='Price history') {
    const table=node('div',undefined,'release-output'); const control=button('Load observed changes',()=>releaseAction(control,async()=>{
      const data=await releaseApi('/prices/changes'); table.replaceChildren(node('p',data.note,'muted'));
      if(!data.changes.length) table.append(node('p','No changes recorded yet. Refresh the public catalog over time.'));
      for(const row of data.changes) {const line=node('div',undefined,'release-change');line.append(node('strong',row.id),node('span',`Input ${money(row.old_input)} → ${money(row.new_input)} / 1M · Output ${money(row.old_output)} → ${money(row.new_output)} / 1M`),node('small',row.seen));table.append(line);}
      releaseNotice(`${data.changes.length} observed changes.`);
    }),'button secondary');releaseBody.append(control,table);
  } else if(mode==='Live route') {
    releaseBody.append(node('p','Experimental routing: two fixed free endpoints, one classifier call, then one generation call. Test with non-sensitive text. No automatic paid fallback.', 'muted'));
    const available=lab.getCatalog().filter(m=>m.executable && m.free_to_run && m.id!=='openrouter/free');
    if(available.length<2){releaseBody.append(node('p','Load the public catalog in Playground, then return here. Two fixed free models are required.'),button('Open Playground',()=>navigate('playground'),'button secondary'));return;}
    const makeSelect=(title)=>{const label=node('label',title), select=node('select');select.className='field';for(const model of available)select.append(new Option(model.name,model.id));label.append(select);releaseBody.append(label);return select;};
    const easy=makeSelect('Easy task model'), hard=makeSelect('Hard task model');hard.selectedIndex=1;
    const prompt=node('textarea');prompt.className='field';prompt.rows=4;prompt.maxLength=4000;prompt.placeholder='Enter a task for the router';const label=node('label','Task');label.append(prompt);
    const answer=node('div',undefined,'release-output');const control=button('Run live route',()=>releaseAction(control,async()=>{if(easy.value===hard.value||!prompt.value.trim())throw Error('Select distinct models and enter a task.');const data=await releaseApi('/routing/live',{easy_model:easy.value,hard_model:hard.value,prompt:prompt.value.trim()});answer.replaceChildren(node('h3',data.branch+' → '+data.selected_model),node('p',data.result.answer,'release-answer'),node('p',data.note,'muted'));releaseNotice('Route completed.');}),'button primary');releaseBody.append(label,control,answer);
  } else if(mode==='Public evidence') {
    const output=node('div',undefined,'release-output');
    const control=button('Open reference library',()=>releaseAction(control,async()=>{
      const r=await fetch('./data/public-evidence.json');if(!r.ok)throw Error('Evidence library could not load.');const data=await r.json();
      output.replaceChildren(node('p',data.scope,'muted'),node('p','Reviewed '+data.reviewed_at,'muted'));
      for(const item of data.records){const row=node('div',undefined,'account-history-row');row.append(node('h3',item.model),node('p',item.license+' · '+item.measurement));
        for(const v of item.scores)row.append(node('p',v.benchmark+': '+v.score+' / 100'));
        for(const [label,url] of [['Model card / license',item.license_source],['Benchmark source',item.benchmark_source]])if(url){const a=node('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';row.append(a,node('p',''));}output.append(row);}
      releaseNotice('Reference values are not automatically applied to ranking.');
    }),'button secondary');releaseBody.append(control,output);
  } else {
    const rows=analysis?.rankedModels || [];const current=analysis?.evaluatedModels.find(r=>r.model.id===selectedId); releaseBody.append(node('p','Cheaper qualified alternatives to the selected candidate. These are estimates, not proof of equivalent workload quality.','muted'));
    if(!current || !finite(current.monthlyCost)) {releaseBody.append(node('p','Select a model with known monthly cost in the calculator.'));return;}
    const options=rows.filter(row=>row.model.id!==current.model.id&&row.monthlyCost<current.monthlyCost);if(!options.length)releaseBody.append(node('p','No cheaper candidate currently meets every hard constraint.'));
    for(const row of options){const line=node('div',undefined,'release-change');line.append(node('strong',row.model.name),node('span',`${money(current.monthlyCost-row.monthlyCost)} estimated monthly saving · ${constraints.qualityDimension||'quality'} ${number(rowQuality(row))} · ${seconds(row.estimatedLatency)}`));releaseBody.append(line);}
  }
}
for(const mode of tools) tabs.append(button(mode,()=>releaseSwitch(mode),'button secondary'));
releasePanel.append(releaseTitle,releaseIntro,tabs,releaseBody,releaseStatus);($('evaluation-extra-tools-body')||$('evaluations-view')).append(releasePanel);releaseSwitch(tools[0]);
const pdfButton=button('Print / Save as PDF',()=>{
  if(!analysis?.success)return;
  let report=$('print-report');if(report)report.remove();report=node('section');report.id='print-report';
  report.append(node('h1','Constraint — Model selection report'),node('p',new Date().toISOString()),node('p',`Budget ${money(constraints.budget)} · Minimum quality ${constraints.minQuality} · Maximum latency ${constraints.maxLatency}s · Context ${constraints.requiredContext} · Open weights ${constraints.requiresOpenWeights?'required':'optional'}`),node('p',`Monthly workload: ${workload.inputTokens} input tokens · ${workload.outputTokens} output tokens · ${workload.avgResponseTokens} average response tokens`));
  report.append(node('h2','Recommended candidate'),node('p',analysis.rankedModels[0]?.model.name||'No qualified model'));
  for(const row of analysis.evaluatedModels){report.append(node('h3',row.model.name),node('p',`${row.qualified?'Qualified':'Not qualified'} · ${money(row.monthlyCost)} / mo · Quality ${number(rowQuality(row))} · ${seconds(row.estimatedLatency)}`),node('p',qualityDescription(row.model)),node('p',priceDescription(row.model)),node('p',latencyDescription(row.model)),node('p',row.failedConstraints.join(', ')||'No failed constraints'));}
  report.append(node('p','Estimates and subjective grades are not guarantees of actual workload quality.'));document.body.append(report);$('export-dialog').close();window.print();
},'button secondary');$('export-dialog').querySelector('.export-options').append(pdfButton);

if(accountId){
  import('./account.js').then(({mountAccount})=>mountAccount({
    id:accountId, storageKey:STORAGE, getWorkspace:()=>({models,comparison:[...comparison],selectedId,constraints,workload,priority:$('ranking-mode').value,priorityValues:readPriorityValues(),scenario:$('scenario').value,exampleApplied,demoOptIn,discoveryInitialized,shortlist:[...shortlist],scenarioRecords,qualityHistory}),
    hasActiveJob:()=>lab.hasActiveJob() || releaseBusy, toast, node, button
  })).catch(()=>toast('Account tools unavailable. Refresh the page.'));
}

// Optional guided tour; the calculator remains independent of onboarding.
if (typeof mountOnboarding === "function") mountOnboarding({ navigate, openDialog, guestMode });

$('chart-host').addEventListener('constraint:chartbrush',e=>{brushIds=e.detail.active?new Set(e.detail.ids):null;candidatePage=0;renderCandidates();$('candidate-page').textContent+=(brushIds?' · chart selection':'');});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{brushIds=null;renderCandidates();}));

async function showModelHistory(model){
  let dialog=$('model-history-dialog');if(!dialog){dialog=node('dialog',undefined,'modal model-modal');dialog.id='model-history-dialog';document.body.append(dialog);}
  dialog.replaceChildren();const heading=node('div',undefined,'modal-heading');heading.append(node('h2',model.name+' · observed history'),button('Close',()=>dialog.close(),'button secondary compact'));const body=node('div');body.setAttribute('aria-live','polite');body.append(node('p','Loading recorded catalog observations…'));dialog.append(heading,body);dialog.showModal();
  try{const data=await releaseApi('/models/history?model_id='+encodeURIComponent(model.id));body.replaceChildren(node('p',data.note||'Only successful observed refreshes are recorded.','field-hint'));const versions=data.versions||[];
    if(!versions.length)body.append(node('p','No stored observations for this exact model ID. Refresh the public catalog to begin recording.'));
    for(let i=0;i<versions.length;i++){const v=versions[i],prev=versions[i+1]?.body,card=v.body||{},row=node('section',undefined,'research-details');row.append(node('h3','Version '+v.version),node('p','Observed '+v.observed_at),node('p','Input '+money(card.input_price_per_million)+' / 1M · output '+money(card.output_price_per_million)+' / 1M'));
      for(const [k,label]of [['input_price_per_million','Input'],['output_price_per_million','Output']])if(finite(prev?.[k])&&finite(card[k]))row.append(node('p',label+' change: '+(prev[k]===0?(card[k]===0?'unchanged':'from zero; percentage undefined'):number((card[k]/prev[k]-1)*100)+'%')));
      row.append(node('code',v.sha256,'snapshot-hash'));body.append(row);}
    if(data.presence?.present===0)body.append(node('p','Absent from the latest observed catalog. That alone does not prove provider deprecation.','field-hint'));
  }catch(e){body.replaceChildren(node('p',e.message||'History could not load.','error'));}
}

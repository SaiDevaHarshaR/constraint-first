import {updateBinaryLedger} from '../engine/statistical-design.js';
import {analyzeEvaluationCSV,parseCSV} from '../engine/evaluation-import.js';
const $=id=>document.getElementById(id);
const toString=v=>String(v??'');
export function mountEvaluationImport({getModels,onApply,onToast}){
 const root=$('local-evidence-import');if(!root)return {open(){}};
 const controls={model:$('local-evidence-model'),file:$('local-evidence-file'),scale:$('local-evidence-scale'),source:$('local-evidence-source'),date:$('local-evidence-date'),run:$('local-evidence-run'),status:$('local-evidence-status'),report:$('local-evidence-report')};
 let preview=null,revision=0;
 const digest=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(x=>x.toString(16).padStart(2,'0')).join('');
 for(const id of ['local-evidence-model','local-evidence-file','local-evidence-scale','local-evidence-source','local-evidence-date','local-evidence-run','local-evidence-protocol','local-evidence-contamination','local-evidence-posterior','local-evidence-independent'])$(id).addEventListener('change',()=>{revision++;preview=null;$('local-evidence-attach').disabled=true;});
 function refresh(){const old=controls.model.value;controls.model.replaceChildren(new Option('Choose a workspace model',''));for(const m of getModels())if(!m.demo)controls.model.append(new Option(m.name,m.id));if([...controls.model.options].some(o=>o.value===old))controls.model.value=old;}
 function open(){refresh();root.open=true;root.scrollIntoView({behavior:'smooth',block:'start'});}
 $('local-evidence-review').addEventListener('click',async()=>{const ticket=++revision;preview=null;$('local-evidence-attach').disabled=true;controls.report.replaceChildren();try{
  const file=controls.file.files?.[0];if(!file||file.size>4_000_000)throw Error('Choose a CSV file smaller than 4 MB.');
  const csv=await file.text();
  if(ticket!==revision)return;
  preview=analyzeEvaluationCSV(csv,{modelId:controls.model.value,scale:controls.scale.value.trim(),sourceUrl:controls.source.value.trim(),observedAt:controls.date.value,runId:controls.run.value.trim()});
  const reviewed=preview;
  if(globalThis.crypto?.subtle){const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(csv));if(ticket!==revision)return;reviewed.file_sha256=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');}
  const protocol=$('local-evidence-protocol').value.trim();preview.protocol=protocol;preview.contamination=$('local-evidence-contamination').value.trim()||'Unknown: training overlap not independently verified.';
  if($('local-evidence-posterior').checked){if(!protocol||!$('local-evidence-independent').checked)throw Error('Supply a fixed grading protocol and attest independent, disjoint cases.');if(!globalThis.crypto?.subtle)throw Error('Secure hashing is unavailable. Use HTTPS or localhost.');const model=getModels().find(m=>m.id===preview.model_id);if(!model||model.demo)throw Error('Choose a real model.');const previousText=model.quality_evidence?.posterior_lineage||null;preview.previousLineage=previousText;const previous=previousText?JSON.parse(model.quality_evidence.posterior_lineage):null;const hashes=await Promise.all(parseCSV(csv).map(r=>digest(preview.dataset_scale+'\u0000'+r.case_id)));if(ticket!==revision)return;preview.ledger=updateBinaryLedger({modelId:preview.model_id,datasetId:preview.dataset_scale,protocol},{runId:preview.run_id,fileHash:preview.file_sha256,sourceUrl:preview.source_url,observedAt:preview.observed_at,passed:preview.passed_cases,caseHashes:hashes},previous);}
  controls.status.textContent=`Reviewed ${preview.total_cases} cases · ${preview.passed_cases} passed · score ${preview.quality_score.toFixed(2)}/100 · Wilson 95% ${preview.interval.low.toFixed(2)}–${preview.interval.high.toFixed(2)}.`;
  controls.report.textContent='Latency: '+(preview.latency_distribution?`P50 ${preview.latency_distribution.p50_seconds.toFixed(3)}s · P95 ${preview.latency_distribution.p95_seconds.toFixed(3)}s (descriptive only)`:preview.latency_note)+'. User-provided data is not independently verified.';
  if(preview.ledger){const p=preview.ledger.posterior;controls.report.textContent+=` Posterior: ${p.mean.toFixed(2)}/100 · 95% credible interval ${p.low.toFixed(2)}–${p.high.toFixed(2)} · ${preview.ledger.total} disjoint cases. ${p.assumptions}`;}
  $('local-evidence-attach').disabled=false;
 }catch(e){if(ticket!==revision)return;preview=null;controls.status.textContent=e.message||'Import failed';$('local-evidence-attach').disabled=true;}});
 $('local-evidence-attach').addEventListener('click',()=>{if(!preview)return;const m=getModels().find(x=>x.id===preview.model_id);if(!m||m.demo)return onToast('Import a real workspace model first.');
  if(preview.ledger&&(m.quality_evidence?.posterior_lineage||null)!==preview.previousLineage){preview=null;$('local-evidence-attach').disabled=true;return onToast('Evidence changed after review. Review this CSV again.');}
  const evidence={kind:'exact_match',scale:preview.dataset_scale,source:preview.source_url,source_url:preview.source_url,method:'User-uploaded case-level binary grading; '+preview.interval.method,date:preview.observed_at,n:preview.total_cases,ci_low:preview.interval.low,ci_high:preview.interval.high,confidence_level:.95,ci_method:preview.interval.method,run_id:preview.run_id,verification:'User supplied; not independently verified'};
  if(preview.protocol)Object.assign(evidence,{dataset_id:preview.dataset_scale,dataset_version:preview.dataset_scale,grading:'binary pass/fail',metric:'binary pass rate',protocol_version:preview.protocol,contamination_notes:preview.contamination});let score=preview.quality_score;
  if(preview.ledger){const p=preview.ledger.posterior;score=p.mean;Object.assign(evidence,{kind:'bayesian_binary',scale:preview.dataset_scale+' / Beta(1,1)',n:preview.ledger.total,passed:preview.ledger.passed,ci_low:p.low,ci_high:p.high,confidence_level:.95,ci_method:p.method,metric:'Beta(1,1) posterior mean',prior_alpha:1,prior_beta:1,posterior_alpha:p.alpha,posterior_beta:p.beta,posterior_method:p.method,cohort_sha256:preview.file_sha256,posterior_lineage:JSON.stringify(preview.ledger)});}
  const next={...m,quality_score:score,quality_evidence:evidence,quality_dimensions:{...m.quality_dimensions,overall:{score,evidence}},user_evaluation_import:{...preview,ledger:undefined,previousLineage:undefined,source_records_not_stored:true}};
  if(onApply(next)!==false){controls.status.textContent=`Attached ${preview.total_cases} graded cases to ${m.name}. Score applies only to ${evidence.scale}; verify before relying on it.`;onToast('Case-level quality evidence attached. Recheck hard constraints.');preview=null;$('local-evidence-attach').disabled=true;}
 });
 return {open,refresh};
}

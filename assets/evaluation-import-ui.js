import {analyzeEvaluationCSV} from '../engine/evaluation-import.js';
const $=id=>document.getElementById(id);
const toString=v=>String(v??'');
export function mountEvaluationImport({getModels,onApply,onToast}){
 const root=$('local-evidence-import');if(!root)return {open(){}};
 const controls={model:$('local-evidence-model'),file:$('local-evidence-file'),scale:$('local-evidence-scale'),source:$('local-evidence-source'),date:$('local-evidence-date'),run:$('local-evidence-run'),status:$('local-evidence-status'),report:$('local-evidence-report')};
 let preview=null;
 function refresh(){const old=controls.model.value;controls.model.replaceChildren(new Option('Choose a workspace model',''));for(const m of getModels())if(!m.demo)controls.model.append(new Option(m.name,m.id));if([...controls.model.options].some(o=>o.value===old))controls.model.value=old;}
 function open(){refresh();root.open=true;root.scrollIntoView({behavior:'smooth',block:'start'});}
 $('local-evidence-review').addEventListener('click',async()=>{preview=null;controls.report.replaceChildren();try{
  const file=controls.file.files?.[0];if(!file||file.size>4_000_000)throw Error('Choose a CSV file smaller than 4 MB.');
  const csv=await file.text();
  preview=analyzeEvaluationCSV(csv,{modelId:controls.model.value,scale:controls.scale.value.trim(),sourceUrl:controls.source.value.trim(),observedAt:controls.date.value,runId:controls.run.value.trim()});
  if(globalThis.crypto?.subtle){const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(csv));preview.file_sha256=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');}
  controls.status.textContent=`Reviewed ${preview.total_cases} cases · ${preview.passed_cases} passed · score ${preview.quality_score.toFixed(2)}/100 · Wilson 95% ${preview.interval.low.toFixed(2)}–${preview.interval.high.toFixed(2)}.`;
  controls.report.textContent='Latency: '+(preview.latency_distribution?`P50 ${preview.latency_distribution.p50_seconds.toFixed(3)}s · P95 ${preview.latency_distribution.p95_seconds.toFixed(3)}s (descriptive only)`:preview.latency_note)+'. User-provided data is not independently verified.';
  $('local-evidence-attach').disabled=false;
 }catch(e){controls.status.textContent=e.message||'Import failed';$('local-evidence-attach').disabled=true;}});
 $('local-evidence-attach').addEventListener('click',()=>{if(!preview)return;const m=getModels().find(x=>x.id===preview.model_id);if(!m||m.demo)return onToast('Import a real workspace model first.');
  const evidence={kind:'exact_match',scale:preview.dataset_scale,source:preview.source_url,source_url:preview.source_url,method:'User-uploaded case-level binary grading; '+preview.interval.method,date:preview.observed_at,n:preview.total_cases,ci_low:preview.interval.low,ci_high:preview.interval.high,confidence_level:.95,ci_method:preview.interval.method,run_id:preview.run_id,verification:'User supplied; not independently verified'};
  const next={...m,quality_score:preview.quality_score,quality_evidence:evidence,quality_dimensions:{...m.quality_dimensions,overall:{score:preview.quality_score,evidence}},user_evaluation_import:{...preview,source_records_not_stored:true}};
  if(onApply(next)!==false){controls.status.textContent=`Attached ${preview.total_cases} graded cases to ${m.name}. Score applies only to ${preview.dataset_scale}; verify before relying on it.`;onToast('Case-level quality evidence attached. Recheck hard constraints.');preview=null;$('local-evidence-attach').disabled=true;}
 });
 return {open,refresh};
}

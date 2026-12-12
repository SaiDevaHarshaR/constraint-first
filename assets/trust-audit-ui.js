import { auditWorkspace } from '../engine/trust-audit.js';
const el=(tag,txt,cls)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=txt;if(cls)node.className=cls;return node;};
function action(text,callback){const b=el('button',text,'button secondary compact');b.type='button';b.addEventListener('click',callback);return b;}
/** Small progressive-disclosure evidence gateway, not another modal. */
export function mountTrustAudit({host,getState,onEdit,onCatalog,onValidate,onDecisions,onAssumptions}){
 if(!host)throw Error('Evidence host missing');
 let expanded=false;
 const details=el('details',undefined,'trust-panel');host.append(details);
 function render(){
   const {models=[],analysis,constraints={}}=getState();const report=auditWorkspace(models,{now:new Date().toISOString(),dimension:constraints.qualityDimension||'overall'});
   const wasOpen=details.open||expanded;details.replaceChildren();
   const summary=el('summary',undefined,'trust-heading');
   const lead=el('span');lead.append(el('strong','Evidence readiness'),el('small',report.total?`${report.ready}/${report.total} documented · ${report.blocked} need evidence`:'No models imported · start with the public catalog'));
   summary.append(lead,el('span','View checklist ↘','trust-expand'));details.append(summary);
   const body=el('div',undefined,'trust-body');
   body.append(el('p','This checklist checks documented provenance, samples and measurement conditions. It does not certify benchmarks or actual provider performance.','field-hint'));
   const bar=el('div',undefined,'trust-track');bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(report.total));bar.setAttribute('aria-valuenow',String(report.ready));bar.setAttribute('aria-label','Models with complete evidence documentation');
   const fill=el('span');fill.style.width=report.total?`${100*report.ready/report.total}%`:'0%';bar.append(fill);body.append(bar);
   if(!report.total){body.append(el('p','No fictional scores are loaded by default. Import a provider listing, then evaluate it on representative tasks.','trust-empty'),action('Browse real listings',onCatalog));}
   else{
     const problems=Object.entries(report.missingCounts).sort((a,b)=>b[1]-a[1]).slice(0,4);
     if(problems.length){const note=el('p',`Most common gaps: ${problems.map(([k,n])=>`${k.replaceAll('_',' ')} (${n})`).join(' · ')}`,'trust-empty');body.append(note);}
     const tableWrap=el('div',undefined,'trust-list');
     const focusModels=report.rows.filter(r=>!r.ready).slice(0,5);
     for(const r of focusModels){const item=el('div',undefined,'trust-row');const name=el('div');name.append(el('strong',r.name),el('small',r.missing.slice(0,3).map(c=>c.replaceAll('_',' ')).join(' · ')+(r.missing.length>3?` · +${r.missing.length-3} more`:'')));item.append(name,action('Inspect evidence',()=>onEdit(r.id)));tableWrap.append(item);}
     if(!focusModels.length) tableWrap.append(el('p','All imported model cards have complete documentation fields. Independently validate results before making a production choice.','field-hint'));
     body.append(tableWrap);
     const actions=el('div',undefined,'trust-actions');actions.append(action('Run golden-set validation',onValidate),action('Review decisions',onDecisions),action('Review cost & load assumptions',onAssumptions),action('Add public models',onCatalog),action('Download coverage report',()=>{const blob=new Blob([JSON.stringify({schema:'constraint-evidence-readiness/v1',generated_at:new Date().toISOString(),...report},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const anchor=el('a');anchor.href=url;anchor.download='constraint-evidence-readiness.json';anchor.click();URL.revokeObjectURL(url);}));body.append(actions);
   }
   if(analysis?.success && analysis.rankedModels?.length){const chosen=analysis.rankedModels[0];const recorded=report.rows.find(r=>r.id===chosen.model.id);if(recorded&&!recorded.ready)body.append(el('p',`Top-ranked ${chosen.model.name} has ${recorded.missing.length} documentation gaps. “Top ranked” is not a validated production recommendation.`,'trust-warning'));}
   details.append(body);details.open=wasOpen;
 }
 details.addEventListener('toggle',()=>{expanded=details.open});render();return {render};
}

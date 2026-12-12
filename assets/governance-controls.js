import {element as el, input, table} from './ui-kit.js';

export const DEFAULT_GOVERNANCE = Object.freeze({
  decision_approvals:2, policy_approvals:2, minimum_cases:20,
  maximum_run_age_days:30, minimum_quality_lower_bound:80,
  maximum_quality_interval_width:25, require_confidence_interval:true,
  allow_imported_runs:false, maximum_catalog_age_seconds:86400,
  max_p95_latency_seconds:null, minimum_latency_samples:100, dataset_sha256:null
});

// These are editable policy requirements. The server validates every value and gate.
export function governanceControls(prefix, current={}) {
  const values={...DEFAULT_GOVERNANCE,...current}, controls={}, root=el('div',undefined,'governance-fields');
  const specs=[
    ['decision_approvals','Independent decision approvals',1,10,1],
    ['policy_approvals','Independent policy approvals',1,10,1],
    ['minimum_cases','Minimum distinct graded cases',1,2000,1],
    ['maximum_run_age_days','Maximum measurement age (days)',1,3650,1],
    ['minimum_quality_lower_bound','Minimum quality lower bound / 100',0,100,.1],
    ['maximum_quality_interval_width','Maximum quality interval width',0,100,.1],
    ['maximum_catalog_age_seconds','Maximum catalog age (seconds)',300,86400,1],
    ['max_p95_latency_seconds','Measured P95 limit (s; blank disables)',.001,86400,.01],
    ['minimum_latency_samples','Minimum successful latency samples',2,2000,1]
  ];
  for(const [key,label,min,max,step] of specs){
    const f=input(label,prefix+'-'+key,{type:'number',value:values[key]??'',min,max,step});
    controls[key]=f.control;root.append(f.wrap);
  }
  const hash=input('Required dataset SHA-256 (optional)',prefix+'-dataset_sha256',{value:values.dataset_sha256||''});
  hash.control.maxLength=64;controls.dataset_sha256=hash.control;root.append(hash.wrap);
  for(const [key,label] of [['require_confidence_interval','Require a recomputed quality interval'],['allow_imported_runs','Allow declared imported measurements (claims are not provider-verified)']]){
    const f=input(label,prefix+'-'+key,{type:'checkbox'});f.control.checked=values[key];controls[key]=f.control;root.append(f.wrap);
  }
  return {root,read(){
    const result={...values};
    for(const [key,c]of Object.entries(controls))result[key]=c.type==='checkbox'?c.checked:c.type==='number'?(c.value===''?null:c.valueAsNumber):c.value.trim()||null;
    for(const [key,label,min,max,step] of specs){
      const v=result[key];
      if(key==='max_p95_latency_seconds'&&v===null)continue;
      if(!Number.isFinite(v)||v<min||v>max||(step===1&&!Number.isInteger(v))){
        controls[key].focus();throw Error(`${label} must be ${step===1?'a whole number':'a number'} between ${min} and ${max}.`);
      }
    }
    if(result.dataset_sha256&&!/^[a-f0-9]{64}$/i.test(result.dataset_sha256))throw Error('The dataset hash must contain exactly 64 hexadecimal characters.');
    if(result.dataset_sha256)result.dataset_sha256=result.dataset_sha256.toLowerCase();
    return result;
  }};
}

export function quorumSummary(gates={}){
  const root=el('div',undefined,'review-quorum');
  for(const [key,label]of [['decision_quorum','Decision review'],['policy_quorum','Policy review']]){
    const q=gates[key];if(!q)continue;
    const line=el('p',`${label}: ${q.approved_count??0} / ${q.required??'?'} independent approvals`,q.valid?'gate-pass':'gate-wait');
    if(q.objections?.length)line.append(el('span',` · ${q.objections.length} active objection(s)`));
    root.append(line);
  }
  const models=gates.evidence_assessment?.models||[];
  if(models.length)root.append(table(['Evidence','Distinct cases','Mean quality','Quality interval','Latency n','Measured P95'],models.map(m=>[
    m.model_id,m.n,m.mean_quality,
    m.quality_interval?`${m.quality_interval.low??m.quality_interval.lower??'?'}–${m.quality_interval.high??m.quality_interval.upper??'?'}`:'Not established',
    m.latency_n,m.p95_latency_seconds??'Not established'
  ])));
  return root;
}

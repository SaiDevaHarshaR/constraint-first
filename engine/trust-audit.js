/** Conservative, transparent evidence checklist. Completeness is not truth. */
const valid = n => typeof n === 'number' && Number.isFinite(n);
const isoDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const https = s => { try { return new URL(s).protocol === 'https:'; } catch { return false; } };
const ageDays = (day, now) => (Date.parse(now) - Date.parse(`${day}T00:00:00Z`))/86400000;
const fresh = (day,now,maxAge) => isoDay(day) && ageDays(day,now)>=0 && ageDays(day,now)<=maxAge;
function mark(ok, code, label, fix) { return {ok: Boolean(ok),code,label,fix}; }
/** Every requirement is evidence-specific. No invented confidence or endpoint identity. */
export function auditModelEvidence(model,{now=new Date().toISOString(),maxAgeDays=90,minCases=30,dimension='overall'}={}) {
  if(!model || typeof model!=='object') throw new TypeError('Expected model');
  const dimensionRecord=model.quality_dimensions?.[dimension];
  const q=dimensionRecord?.evidence || (dimension==='overall'?model.quality_evidence:null) || {};
  const qualityScore=dimensionRecord?.score ?? (dimension==='overall'?model.quality_score:null);
  const lat=model.latency_evidence || {};
  const profile=Array.isArray(model.latency_profiles)?model.latency_profiles.find(p=>p.measurement_kind==='end_to_end' && Array.isArray(p.response_samples) && p.response_samples.filter(x=>x.success === true && valid(x.latency_seconds)).length >= 100):null;
  const observation=profile || lat;
  const url=model.pricing_source_url || model.pricing_evidence?.source_url;
  const date=(model.observed_at || model.pricing_evidence?.observed_at || '').slice(0,10);
  const qualityDate=(q.date || q.measured_at || '').slice(0,10);
  const latDate=(observation.date || observation.observed_at || '').slice(0,10);
  const qualitySource=q.source_url || q.methodology_url || q.source;
  const checks=[
    mark(!model.demo,'not_demo','Real model identity','Replace fictional example models with verified listings.'),
    mark(valid(model.input_price_per_million)&&valid(model.output_price_per_million),'prices','Input/output list prices','Import currently published provider prices.'),
    mark(https(url),'pricing_source','Attributable pricing source','Attach an HTTPS provider pricing URL.'),
    mark(isoDay(date)&&fresh(date,now,maxAgeDays),'pricing_fresh','Fresh pricing observation',`Refresh or verify prices within ${maxAgeDays} days.`),
    mark(valid(qualityScore)&&qualityScore>=0&&qualityScore<=100,'quality','Measured comparable quality score','Run a representative, versioned golden set.'),
    mark(Boolean(q.scale)&&Boolean(q.method)&&https(qualitySource),'quality_source','Method, scale and source URL','Attach the methodology, exact evaluation scale, and source URL.'),
    mark(isoDay(qualityDate)&&fresh(qualityDate,now,maxAgeDays),'quality_fresh','Fresh quality observation',`Attach a quality measurement within ${maxAgeDays} days.`),
    mark(Number.isInteger(q.n)&&q.n>=minCases,'quality_samples','Quality sample size',`Supply at least ${minCases} independently graded cases.`),
    mark(valid(q.ci_low)&&valid(q.ci_high)&&q.ci_low<=q.ci_high&&Boolean(q.ci_method),'quality_interval','Quality uncertainty interval','Attach justified interval bounds and calculation method.'),
    mark(model.latency_mode==='empirical_distribution'&&Boolean(profile) || model.latency_mode==='observed_workload'&&valid(lat.mean_response_seconds)&&Number.isInteger(lat.n)&&lat.n>=100,'measured_latency','Observed end-to-end latency with >=100 successes','Collect at least 100 successful responses at the actual workload and load conditions; include failures separately.'),
    mark(Boolean(observation.source)&&fresh(latDate,now,maxAgeDays),'latency_source','Dated latency source','Attach a dated and attributable endpoint measurement.'),
    mark(Boolean(observation.workload_scope)&&typeof observation.workload_scope==='object'&&Object.keys(observation.workload_scope).length>0,'latency_scope','Measurement workload and load scope','Record tokens, concurrency, region, and endpoint identity.'),
  ];
  // An interval over a single benchmark is not an SLA. This gate never issues certification.
  const passed=checks.filter(c=>c.ok).length;
  return {id:model.id||'',name:model.name||model.id||'Unnamed',ready:checks.every(c=>c.ok),passed,total:checks.length,checks,missing:checks.filter(c=>!c.ok).map(c=>c.code),status:model.demo?'fictional':passed===checks.length?'documentation_complete':'insufficient_evidence',
    notice:'Documentation completeness is not independent validation, a capacity guarantee, or an accuracy certificate.'};
}
export function auditWorkspace(models,options={}){
  if(!Array.isArray(models))throw new TypeError('Expected models array');
  const rows=models.map(m=>auditModelEvidence(m,options));
  const ready=rows.filter(r=>r.ready).length;
  const counts={};for(const r of rows)for(const c of r.checks)if(!c.ok)counts[c.code]=(counts[c.code]||0)+1;
  return {total:rows.length,ready,blocked:rows.length-ready,rows,missingCounts:counts,
    note:'Documentation coverage only. Empty, missing, historical, fictional or incompatible measurements never become certified.'};
}

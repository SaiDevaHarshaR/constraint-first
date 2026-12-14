import {DEFAULT_METHOD} from '../engine/decision-science.js';
import { element as el, action, input, select, sourceLink, request } from './ui-kit.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const clone = value => JSON.parse(JSON.stringify(value));
const fmt = value => finite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'Not reported';

// A published checkpoint score never attests to a provider route or a user's tasks.
export function attachPublicBenchmark(model, record, snapshot = {}) {
  const quality = record?.quality;
  if (!model || !Array.isArray(record?.catalog_ids) || !record.catalog_ids.includes(model.id)) throw Error('This benchmark is not mapped to this exact catalog ID.');
  if (!quality || !finite(quality.score) || quality.score < 0 || quality.score > 100 || !quality.dimension || !quality.evidence?.scale) throw Error('The published benchmark record is incomplete.');
  const evidence = { ...clone(quality.evidence), kind: 'public_benchmark', comparison_required:true, endpoint_verified: false, source_verified:false,
    record_id: record.id, checkpoint: record.checkpoint,
    retrieval: { observed_at: snapshot.observed_at || null, content_sha256: snapshot.content_sha256 || null, origin: snapshot.origin || 'unknown' } };
  if(typeof record.match_kind==='string')evidence.catalog_match_kind=record.match_kind;
  if(typeof record.mapping_note==='string')evidence.catalog_mapping_note=record.mapping_note;
  if(typeof record.version_pinned==='boolean')evidence.catalog_version_pinned=record.version_pinned;
  const next = { ...model, quality_dimensions: { ...model.quality_dimensions, [quality.dimension]: { score: quality.score, evidence } } };
  if (quality.dimension === 'overall') { next.quality_score = quality.score; next.quality_evidence = evidence; }
  return next;
}

export function mountBenchmarkLibrary({ getState, getApiBase, patchModel, applyInputs, onMeasure, onValidate, navigate, toast }) {
  const dialog = el('dialog', undefined, 'modal benchmark-library'); dialog.id = 'benchmark-library';
  dialog.setAttribute('aria-labelledby', 'benchmark-library-title');
  const header = el('div', undefined, 'modal-heading'), titleWrap = el('div'), title = el('h2', 'Start with attributable evidence.'); title.id = 'benchmark-library-title';
  titleWrap.append(el('p', 'PUBLIC BENCHMARK LIBRARY', 'eyebrow'), title);
  header.append(titleWrap, action('Close', () => dialog.close(), 'button secondary compact'));
  const intro = el('p', 'Published results retain their configuration, benchmark release, and any reported case counts. Provider prices are fetched separately. These results do not measure your workload or hosted endpoint.', 'field-hint');
  const toolbar = el('div', undefined, 'benchmark-library-tools'), search = input('Find a checkpoint', 'benchmark-library-search', { type: 'search' });
  search.control.placeholder = 'Search model, checkpoint or benchmark';
  const sourceChoice=select('Benchmark source','benchmark-library-source',[['aider','Aider coding (published runs)'],['livebench','LiveBench v1 (28 historical configurations)']]);
  const category=select('Metric dimension','benchmark-library-dimension',[['all','All dimensions'],['coding','Coding'],['reasoning','Reasoning'],['agentic_coding','Agentic coding'],['mathematics','Mathematics'],['data_analysis','Data analysis'],['language','Language'],['instruction_following','Instruction following']]);
  const refresh = action('Refresh public source', () => load(true), 'text-button');
  toolbar.append(sourceChoice.wrap,category.wrap,search.wrap, refresh);
  sourceChoice.control.onchange=()=>{payload=null;load(false);};category.control.onchange=draw;
  const status = el('p', undefined, 'lab-status'); status.id = 'benchmark-library-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const source = el('div', undefined, 'benchmark-source'), list = el('div', undefined, 'benchmark-records');
  list.id = 'benchmark-library-records';
  dialog.append(header, intro, toolbar, status, source, list); document.body.append(dialog);
  let payload = null, focusedId = null, revision = 0, catalog = null, busy = false;
  const say = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
  search.control.oninput = draw;

  async function load(force = false) {
    const ticket = ++revision; busy = true; refresh.disabled = true;
    list.setAttribute('aria-busy', 'true'); say('Loading published benchmark records…');
    try {
      let data, local = false;
      try { if(sourceChoice.control.value==='livebench'){const r=await fetch('./data/livebench-evidence.json');if(!r.ok)throw Error('Bundled LiveBench source unavailable.');data=await r.json();}else data = await request(getApiBase(), '/evidence/public' + (force ? '?refresh=true' : '')); }
      catch (error) {
        if(sourceChoice.control.value==='livebench')throw error;
        const response = await fetch('./data/aider-evidence.json');
        if (!response.ok) throw error;
        data = await response.json(); local = true;
      }
      if (ticket !== revision) return;
      if (!Array.isArray(data.records)) throw Error('The evidence source did not return benchmark records.');
      payload = data; payload.localFallback = local;
      if(local&&payload.snapshot){const age=(Date.now()-Date.parse(payload.snapshot.observed_at))/1000;payload.snapshot.stale=payload.snapshot.stale===true||!Number.isFinite(age)||age<0||Number.isFinite(payload.snapshot.max_age_seconds)&&age>payload.snapshot.max_age_seconds;}
      say(sourceChoice.control.value==='livebench'?`${data.configuration_count} historical configurations · ${data.records.length} category records. This is a frozen release, not a live refresh.`:local ? 'Showing the bundled published snapshot. Source refresh is unavailable; original run dates remain visible.' : `${data.records.length} published results loaded. Review the checkpoint mapping before attachment.`);
      draw();
    } catch (error) {
      if (ticket !== revision) return;
      say(error.message, true); list.replaceChildren(el('p', 'You can still add your own sourced evidence or validate actual outputs on a golden set.', 'field-hint'));
    } finally { if (ticket === revision) { busy = false; refresh.disabled = false; list.removeAttribute('aria-busy'); } }
  }

  function draw() {
    list.replaceChildren(); source.replaceChildren(); if (!payload) return;
    const metadata = payload.source || {}, snapshot = payload.snapshot || {};
    source.append(sourceLink(metadata.label || 'Original benchmark source', metadata.url),
      el('p', `Snapshot observed: ${snapshot.observed_at || 'Not reported'} · ${snapshot.origin || (payload.localFallback ? 'bundled' : 'remote')}${snapshot.stale ? ' · stale' : ''}`, 'field-hint'));
    if (metadata.methodology_url) source.append(sourceLink('Benchmark methodology', metadata.methodology_url));
    if (metadata.license) source.append(el('small', `${metadata.license} · ${metadata.attribution || 'See original attribution'}`, 'field-hint'));
    for (const warning of payload.warnings || []) source.append(el('p', warning, 'field-hint'));
    const query = search.control.value.trim().toLowerCase();
    const records = payload.records.filter(r => (category.control.value==='all'||r.quality?.dimension===category.control.value)&&Array.isArray(r.catalog_ids) && (!focusedId || r.catalog_ids.includes(focusedId)) &&
      (!query || [r.display_name, r.checkpoint, r.benchmark, ...(r.catalog_ids || [])].join(' ').toLowerCase().includes(query)))
      .sort((a,b)=>(b.quality?.score??b.score??-1)-(a.quality?.score??a.score??-1));
    source.append(el('p',`${records.length} matching published configurations, ordered by score. Multiple rows for one model represent different test settings; they are not independent endpoint measurements.`,'field-hint'));
    if (focusedId) source.append(action('Show every reviewed checkpoint', () => { focusedId = null; draw(); }, 'text-button'));
    if(sourceChoice.control.value==='livebench'&&!focusedId){
      const dims=category.control.value==='all'?'coding':category.control.value;
      const cohort=payload.records.filter(r=>r.quality.dimension===dims&&r.catalog_ids.length);
      const cohortButton=action('Import reviewed '+dims.replaceAll('_',' ')+' cohort',async()=>{
        if(getState().sharedLocked||busy)return;cohortButton.disabled=true;
        try{if(!confirm('Import current matching catalog listings and attach historical LiveBench scores on ONE common scale? These model-family matches are provisional; no endpoint parity, timing or confidence intervals are claimed. Existing quality evidence on this dimension will be replaced.'))return;
          const state=getState(),started=revision,sourceSnapshot=payload.snapshot;const data=await request(getApiBase(),'/models');if(started!==revision||sourceChoice.control.value!=='livebench'||!dialog.open)throw Error('Evidence source changed; reopen the cohort.');if(!Array.isArray(data.models))throw Error('Catalog response is invalid.');if(getState().sharedLocked)throw Error('Workspace is locked.');
          let count=0;for(const record of cohort)for(const listing of data.models.filter(m=>record.catalog_ids.includes(m.id)&&!m.demo)){const current=getState().models.find(m=>m.id===listing.id)||listing;const updated=attachPublicBenchmark(current,record,sourceSnapshot);if(patchModel(updated))count++;}
          if(!count)throw Error('No currently available listing matches the reviewed mappings. No model was fabricated.');
          applyInputs({...state.constraints,qualityDimension:dims,qualityScale:cohort[0].quality.evidence.scale,decisionMethod:{...DEFAULT_METHOD}},state.workload);
          say(`${count} current listings with provisional ${dims} evidence. Attach matching latency evidence or validate your golden set before a recommendation.`);toast('Historical cohort imported; endpoint validation remains necessary.');
        }catch(error){say(error.message,true);}finally{cohortButton.disabled=false;}
      },'button primary compact');cohortButton.disabled=!cohort.length||getState().sharedLocked;source.append(cohortButton,el('p','Imports only exact currently returned IDs with a reviewed family association; no invented prices or speed.','field-hint'));
    }
    if (!records.length) { list.append(el('p', focusedId ? 'This exact catalog ID has no reviewed public result in this source. Use your golden set or provide another attributable benchmark.' : 'No matching checkpoint in this published source. Try another model name.', 'operation-state')); return; }
    for (const [recordIndex, record] of records.slice(0, 100).entries()) {
      const quality = record.quality || {}, evidence = quality.evidence || {}, card = el('article', undefined, 'benchmark-record');
      card.append(el('h3', record.display_name || record.checkpoint), el('code', record.checkpoint || '', 'model-exact-id'));
      const metrics = el('div', undefined, 'benchmark-record-metrics');
      for (const [label, value] of [['Published score', `${fmt(quality.score ?? record.score)} / 100`], ['Evaluated cases', record.n ?? evidence.n ?? 'Not reported'], ['Run date', record.reported_at || evidence.date || 'Not reported']]) {
        const metric = el('div'); metric.append(el('small', label), el('strong', value)); metrics.append(metric);
      }
      card.append(metrics, el('p', record.benchmark || evidence.scale || '', 'field-hint'));
      if (finite(evidence.ci_low) && finite(evidence.ci_high)) card.append(el('p', `${finite(evidence.confidence_level)?fmt(evidence.confidence_level*100)+'%':'Confidence unreported'} interval ${fmt(evidence.ci_low)}–${fmt(evidence.ci_high)} · ${evidence.ci_method || 'See methodology'}`, 'benchmark-interval'));
      else card.append(el('p', 'No usable confidence interval reported. Strict evidence policy may exclude this result.', 'field-hint'));
      if (evidence.method) card.append(el('p', evidence.method, 'field-hint'));
      const inspect = el('details', undefined, 'research-details'); inspect.append(el('summary', 'Test setup, mapping and limitations'), el('pre', JSON.stringify(record.settings || {}, null, 2), 'json-preview'));
      inspect.append(el('p', `Catalog mapping: ${record.catalog_ids.join(', ') || 'Not mapped'} · ${record.match_kind || 'Review the exact checkpoint'}`, 'field-hint'));
      for (const limitation of record.limitations || []) inspect.append(el('p', limitation, 'field-hint'));
      card.append(inspect,sourceLink('Exact source record',evidence.source_url||record.source_url));
      const acknowledgment=input('Use this historical checkpoint result as provisional evidence, with the stated setup and endpoint limitations.','benchmark-ack-'+recordIndex,{type:'checkbox'});acknowledgment.wrap.classList.add('benchmark-acknowledgment');card.append(acknowledgment.wrap);
      const actions = el('div', undefined, 'research-actions'), matching = getState().models.filter(m => !m.demo && record.catalog_ids.includes(m.id));
      const outcome = el('div', undefined, 'benchmark-attachment'); outcome.setAttribute('role', 'status');
      if (matching.length) for (const m of matching) actions.append(action(`Attach to ${m.name}`, () => attach(record, m, outcome,acknowledgment.control.checked), 'button primary compact'));
      else actions.append(action('Find matching catalog listing', async event => {
        const button = event.currentTarget; if (busy || button.disabled) return; button.disabled = true;
        outcome.replaceChildren(el('p', 'Checking current listing IDs and prices…', 'field-hint'));
        try {
          if (!catalog) { const data = await request(getApiBase(), '/models'); if (!Array.isArray(data.models)) throw Error('The catalog response is invalid.'); catalog = data.models; }
          const candidates = catalog.filter(m => record.catalog_ids.includes(m.id) && !m.demo);
          outcome.replaceChildren();
          if (!candidates.length) { outcome.append(el('p', 'No current provider listing matches the reviewed IDs. The published checkpoint is retained as a reference; no route or price was invented.', 'field-hint')); return; }
          const choice = select('Exact provider listing', 'benchmark-listing-' + recordIndex, candidates.map(m => [m.id, m.name + ' · ' + m.id]));
          outcome.append(choice.wrap, action('Add listing and attach benchmark', () => attach(record, candidates.find(m => m.id === choice.control.value), outcome,acknowledgment.control.checked), 'button primary compact'));
        } catch (error) { outcome.replaceChildren(el('p', error.message, 'lab-status error')); }
        finally { button.disabled = false; }
      }, 'button secondary compact'));
      for (const button of actions.querySelectorAll('button')) button.disabled = getState().sharedLocked === true||record.catalog_ids.length===0;
      card.append(actions, outcome); list.append(card);
    }
    if (records.length > 100) list.append(el('p', `Showing 100 of ${records.length}. Narrow the search to inspect the rest.`, 'field-hint'));
  }

  function attach(record, model, outcome,acknowledged) {
    try {
      const state = getState(); if (state.sharedLocked) throw Error('Unlock a copy of this decision before attaching evidence.');
      if(!acknowledged)throw Error('Review the run setup and acknowledge its historical, provisional scope before attaching.');
      const current = state.models.find(m => m.id === model.id) || model;
      const updated = attachPublicBenchmark(current, record, payload.snapshot);
      if (!patchModel(updated)) throw Error('The model could not be updated. Review its required fields.');
      applyInputs({ ...state.constraints, qualityDimension: record.quality.dimension, qualityScale: record.quality.evidence.scale, decisionMethod:{...DEFAULT_METHOD,...state.constraints.decisionMethod,requireComparable:true} }, state.workload);
      outcome.replaceChildren(el('p', 'Published evidence attached. Its original run date and test settings are preserved. Hosted endpoint identity and workload latency still need validation.', 'operation-state'));
      const actions = el('div', undefined, 'research-actions');
      actions.append(action('Validate on my golden set', () => { dialog.close(); onValidate(updated); }), action('Measure this endpoint', () => { dialog.close(); onMeasure(updated); }), action('Review quality requirement', () => { dialog.close(); navigate('select'); const control=document.getElementById('quality');control?.scrollIntoView({behavior:'auto',block:'center'});control?.focus(); }, 'text-button'));
      outcome.append(actions); toast('Published benchmark attached on its named '+record.quality.dimension+' scale.');
    } catch (error) { outcome.replaceChildren(el('p', error.message, 'lab-status error')); }
  }
  async function open(model) {
    focusedId = model?.id || null; search.control.value = ''; if (!dialog.open) dialog.showModal();
    if (payload) draw(); else await load();
  }
  return { open, refresh: () => load(true) };
}

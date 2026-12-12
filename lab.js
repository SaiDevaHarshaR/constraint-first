import { initResearchLab, normalizeImportedRun, latencyProfileFromProbe, evaluationEvidenceSummary } from './assets/lab-research.js';
/* Constraint AI Lab. Explicit model calls, observable jobs, and safe text rendering. */
const node = (tag, text, cls) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = String(text);
  if (cls) element.className = cls;
  return element;
};
const finite = value => typeof value === 'number' && Number.isFinite(value);
const number = value => finite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'Unknown';
const money = value => finite(value) ? '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < .01 ? 6 : 2 }) : 'Unknown';
const seconds = value => finite(value) ? value.toFixed(2) + 's' : 'Unknown';
const button = (text, action, cls = 'button secondary') => {
  const element = node('button', text, cls);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
};
const terminal = status => ['completed', 'failed', 'cancelled'].includes(status);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const executable = model => !model.demo && (model.executable === true && model.free_to_run === true);

function errorDetails(error) {
  if (!error) return { message: 'The request could not be completed.' };
  if (typeof error === 'string') return { message: error };
  if (Array.isArray(error)) return { message: error.map(item => item.msg || item.message || 'Invalid request').join(' · ') };
  const fields = error.fields?.map(field => `${field.field}: ${field.message}`).join(' · ');
  return { ...error, message: [error.message || 'The request could not be completed.', fields].filter(Boolean).join(' ') };
}
function downloadJSON(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = node('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// Model output is untrusted. Every fragment is rendered as text; HTML is never executed.
function inlineMarkdown(parent, text) {
  for (const part of String(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g)) {
    if (part.startsWith('`') && part.endsWith('`')) parent.append(node('code', part.slice(1, -1)));
    else if (part.startsWith('**') && part.endsWith('**')) parent.append(node('strong', part.slice(2, -2)));
    else {
      const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (match) {
        try {
          const url = new URL(match[2]);
          if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid link');
          const link = node('a', match[1]); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; parent.append(link);
        } catch { parent.append(document.createTextNode(part)); }
      } else parent.append(document.createTextNode(part));
    }
  }
}
export function renderAnswer(text) {
  const host = node('div', undefined, 'lab-answer');
  const lines = String(text || 'No visible answer was returned.').replace(/\r/g, '').split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    if (/^\s*```/.test(line)) {
      const language = line.trim().slice(3).trim(), code = []; index++;
      while (index < lines.length && !/^\s*```/.test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      const block = node('div', undefined, 'lab-code-block'), top = node('div', undefined, 'lab-code-heading');
      const copy = button('Copy code', async () => { copy.textContent = await copyText(code.join('\n')) ? 'Copied' : 'Copy unavailable'; }, 'lab-text-button');
      top.append(node('span', language || 'Code'), copy);
      const pre = node('pre'); pre.append(node('code', code.join('\n'))); block.append(top, pre); host.append(block); continue;
    }
    if (line.includes('|') && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] || '')) {
      const wrap = node('div', undefined, 'lab-table-wrap'), table = node('table');
      const cells = value => value.trim().replace(/^\||\|$/g, '').split('|').map(value => value.trim());
      const heading = node('tr'); for (const value of cells(line)) { const th = node('th'); inlineMarkdown(th, value); heading.append(th); }
      const thead = node('thead'); thead.append(heading); table.append(thead); index += 2;
      const tbody = node('tbody');
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        const row = node('tr'); for (const value of cells(lines[index++])) { const td = node('td'); inlineMarkdown(td, value); row.append(td); } tbody.append(row);
      }
      table.append(tbody); wrap.append(table); host.append(wrap); continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)/);
    if (heading) { const h = node('h4'); inlineMarkdown(h, heading[1]); host.append(h); index++; continue; }
    if (/^\s*(?:[-*+]\s+|\d+\.\s+)/.test(line)) {
      const ordered = /^\s*\d+\./.test(line), list = node(ordered ? 'ol' : 'ul');
      while (index < lines.length && /^\s*(?:[-*+]\s+|\d+\.\s+)/.test(lines[index])) {
        const li = node('li'); inlineMarkdown(li, lines[index++].replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/, '')); list.append(li);
      }
      host.append(list); continue;
    }
    const paragraph = node(line.startsWith('> ') ? 'blockquote' : 'p');
    inlineMarkdown(paragraph, line.replace(/^> /, '')); host.append(paragraph); index++;
  }
  return host;
}

function progressMarkup(scope) {
  return `<div class="lab-run-state" id="${scope}-progress" hidden role="status" aria-live="polite">
    <div class="lab-run-top"><span class="lab-spinner" aria-hidden="true"></span><div><strong id="${scope}-phase">Starting…</strong><span class="lab-run-count" id="${scope}-calls">Preparing requests</span></div><span id="${scope}-elapsed">0s</span><button type="button" class="button secondary lab-small" id="${scope}-resume" hidden>Reconnect</button><button type="button" class="button secondary lab-small" id="${scope}-cancel">Stop run</button></div>
    <div class="lab-progress-track"><div id="${scope}-bar"></div></div>
  </div>`;
}

export function initLab({ guestMode = false, getApiBase = () => 'http://localhost:8000', getEvidence = () => null, getComparisonModels = () => [], onCatalog = () => {}, onToast = () => {}, onBenchmarkEvidence = () => {}, onLatencyEvidence = () => {}, onNavigate = () => {} } = {}) {
  const $ = id => document.getElementById(id);
  let catalog = [], datasets = [], selected = new Set(), connection = null;
  const guestLiveEnabled=()=>guestMode&&connection?.guest_live_enabled===true;
  const guestLimits=()=>({max_models:2,max_tokens:512,max_prompt_chars:1500,...connection?.guest_live_limits});
  const benchmarkLimit=()=>{const value=connection?.execution_limits?.benchmark_max_calls;return Number.isSafeInteger(value)&&value>=1&&value<=240?value:24;};
  const MAX_EDITOR_CASES=200;
  let activeJob = null, timer = null, catalogBusy = false, saving = false, lastRun = null, lastBenchmark = null, lastDecision = null;
  let responseSignature = '', pollVersion = 0, research = null, datasetEditingId = null, validation=null, lastProbe=null, lastHostedJobId=null;
  let evaluationMode='dataset',evaluationPanels=null,evaluationButtons=null;
  const localDatasetKey='constraint.v12.local-datasets';
  function localSets(){try{const value=JSON.parse(localStorage.getItem(localDatasetKey)||'[]');return Array.isArray(value)?value.filter(d=>d&&typeof d.id==='string'&&Array.isArray(d.cases)).slice(-24):[];}catch{return [];}}
  const datasetCalls=dataset=>(dataset?.cases||[]).reduce((n,c)=>n+((c.grading==='exact'||c.grading==='human')?1:1+(research?.judgeCount()||1)),0);
  function researchDataset(){const draft=readDataset(),current=currentDataset();return current&&JSON.stringify(draft.cases)===JSON.stringify(current.cases)&&draft.name===current.name?{...current,...draft}:draft;}
  let catalogAttempted = false, catalogLoaded = false, catalogFailed = false, catalogRequest = null, catalogEpoch = 0;

  $('playground-view').innerHTML = `
    <header class="lab-page-heading"><div><p class="eyebrow">EXPERIMENT / LIVE MODELS</p><h1>One prompt. Different perspectives.</h1><p class="muted">Test a model, or compare up to six real responses side by side.</p></div><div class="lab-connection-group"><span class="lab-connection" id="lab-connection">Checking backend…</span><button type="button" class="button secondary" id="lab-check">Check connection</button></div></header>
    <p id="lab-notice" class="lab-notice" role="status"></p>
    <div class="lab-workspace">
      <aside class="panel lab-model-picker"><div class="lab-section-heading"><h2>Choose your models</h2><span id="lab-selection-count" class="lab-count">0 / 6</span></div><p class="muted lab-help">Free text endpoints from the public registry. Availability is checked when you run.</p><button type="button" class="button primary lab-full" id="lab-load">Load free model catalog ↗</button><label class="lab-search-label" for="lab-search">Search models or providers</label><input class="field" type="search" id="lab-search" placeholder="Search Google, Meta, Qwen…" autocomplete="off"><div id="lab-catalog-meta" class="lab-catalog-meta" role="status" aria-live="polite">Free listings load when you open Playground.</div><div id="lab-models" class="lab-model-list"></div><div class="lab-inline-actions"><button type="button" id="lab-import-selection" class="lab-text-button">Use comparison selection</button><button type="button" id="lab-clear-selection" class="lab-text-button">Clear</button></div></aside>
      <div class="lab-compose-column"><section class="panel lab-composer"><div class="lab-section-heading"><h2>Your prompt</h2><span class="lab-count" id="lab-prompt-count">0 / 4,000</span></div><div class="lab-chips" id="lab-selected-chips"></div><label class="lab-sr" for="lab-prompt">Prompt sent to every selected model</label><textarea id="lab-prompt" class="lab-prompt" maxlength="4000" rows="8" placeholder="Give every model the same task. What would you like to compare?"></textarea><div class="lab-prompt-examples"><span>Try a task</span><button class="lab-text-button" type="button" data-lab-example="reasoning">Reasoning ↗</button><button class="lab-text-button" type="button" data-lab-example="code">Code ↗</button><button class="lab-text-button" type="button" data-lab-example="instructions">Instructions ↗</button></div><div class="lab-composer-footer"><label for="lab-max-tokens">Output limit <select id="lab-max-tokens" class="field"><option value="300">300 tokens</option><option value="600" selected>600 tokens</option><option value="1200">1,200 tokens</option><option value="2000">2,000 tokens</option></select></label><div class="lab-inline-actions"><button type="button" class="button secondary" id="lab-evaluate">Run + judge</button><button type="button" class="button primary" id="lab-run">Run prompt →</button></div></div><p class="lab-call-plan" id="lab-call-plan">Select at least one model to run.</p></section>${progressMarkup('lab')}<p class="lab-status" id="lab-status" aria-live="polite"></p><div class="lab-results-heading"><div><h2>Responses</h2><p id="lab-results-caption" class="muted">Actual answers appear here after you run a prompt.</p></div><button type="button" class="button secondary lab-small" id="lab-export" disabled>Export JSON ↓</button></div><div id="lab-results" class="lab-response-grid"></div></div>
    </div>`;

  $('evaluations-view').innerHTML = `
    <header class="lab-page-heading"><div><p class="eyebrow">EVALUATE / YOUR WORKLOAD</p><h1>A benchmark that matters to you.</h1><p class="muted">Bring questions and reference answers. Compare results on your own golden set.</p></div><span class="lab-count">Versioned sets · Measured outputs · Human review</span></header>
    <div class="lab-evaluation-grid"><section class="panel lab-dataset-editor"><div class="lab-section-heading"><div><span class="eyebrow">01 / GOLDEN SET</span><h2>Build an evaluation set</h2></div><button type="button" id="eval-example" class="lab-text-button">Load example ↗</button></div><label for="eval-name">Dataset name</label><input class="field" id="eval-name" maxlength="100" placeholder="e.g. Support assistant essentials"><div id="eval-cases" class="lab-cases"></div><div class="lab-inline-actions"><button type="button" class="button secondary" id="eval-add-case">+ Add case</button><span class="lab-count" id="eval-case-count">1 / 200 cases</span></div><details class="lab-import"><summary>Import JSON instead</summary><p class="lab-help">Use a JSON array with <code>prompt</code> and <code>reference</code> for each case. Ordinary questions belong in the fields above.</p><label class="lab-sr" for="eval-json">Dataset JSON</label><textarea id="eval-json" class="field" rows="4" placeholder='[{"prompt":"What is DNS?","reference":"DNS resolves names to IP addresses."}]'></textarea><button type="button" class="button secondary lab-small" id="eval-import">Import into editor</button><p class="lab-status" id="eval-import-status" aria-live="polite"></p></details><div class="lab-inline-actions lab-save-actions"><button type="button" class="button primary" id="eval-save">Save dataset →</button><button type="button" class="lab-text-button" id="eval-download">Download JSON</button></div><p class="lab-status" id="eval-status" aria-live="polite"></p></section>
    <section class="panel lab-benchmark-launch"><span class="eyebrow">02 / BENCHMARK</span><h2>Put models to the test</h2><p class="muted lab-help">Uses the real models selected in Playground. Exact and human cases use one generation. Semantic cases add the selected judge calls.</p><div class="lab-field-heading"><label for="eval-dataset">Saved evaluation set</label><button type="button" class="lab-text-button" id="eval-refresh">Refresh ↻</button></div><select id="eval-dataset" class="field" disabled><option value="">Connect the backend to load datasets</option></select><div id="eval-preview" class="lab-dataset-preview"></div><button type="button" class="lab-text-button" id="eval-edit-selected" disabled>Load a copy into the editor ↗</button><div class="lab-benchmark-models"><span class="lab-label">Selected models</span><div id="eval-model-names" class="lab-chips"></div><button type="button" id="eval-use-comparison" class="lab-text-button">Use comparison selection ↗</button></div><div class="lab-benchmark-plan" id="eval-plan">Save an evaluation set to start.</div><button type="button" class="button primary lab-full" id="eval-run" disabled>Run benchmark →</button><p id="benchmark-call-limit" class="lab-help">Up to 24 provider calls per run until host policy is loaded. Judge scores are subjective evaluations, not measured accuracy.</p>${progressMarkup('bench')}<p class="lab-status" id="bench-status" aria-live="polite"></p></section></div>
    <section class="lab-benchmark-output"><div class="lab-results-heading"><div><h2>Benchmark results</h2><p class="muted" id="bench-caption">Only fully evaluated models enter the final ranking.</p></div><button type="button" class="button secondary lab-small" id="bench-export" disabled>Export results ↓</button></div><div id="bench-results" class="lab-benchmark-grid"></div></section>
    <section class="panel lab-intelligence"><div class="lab-section-heading"><div><span class="eyebrow">03 / DECISION BRIEF</span><h2>Turn evidence into a decision.</h2></div><span class="lab-count">Calculator estimates</span></div><p class="muted lab-help">Use your current model constraints to build a shortlist. An optional AI interpretation describes the calculated result.</p><div class="lab-decision-actions"><div class="lab-inline-actions"><button type="button" class="button primary" id="decision-local">Build shortlist →</button><button type="button" class="button secondary" id="decision-ai">Generate AI brief</button></div><div class="lab-route-controls"><label for="decision-share">Easy workload <output id="decision-share-value">70%</output></label><input type="range" id="decision-share" min="0" max="100" step="5" value="70"><button type="button" class="button secondary" id="decision-route">Simulate routing</button></div></div><p id="decision-evidence-caption" class="lab-help"></p>${progressMarkup('decision')}<p class="lab-status" id="decision-status" aria-live="polite"></p><div id="decision-results"></div></section>`;


  const validationPanel=node('section',undefined,'panel lab-validation-path');validationPanel.id='validation-path';validationPanel.innerHTML=`<div class="lab-section-heading"><div><span class="eyebrow">VALIDATE / EXACT SHORTLIST</span><h2>Turn this selection into measured evidence.</h2></div><span class="lab-count">1. Set → 2. Outputs → 3. Decision</span></div><h3 id="validation-model"></h3><div id="validation-models" class="lab-validation-models"></div><p id="validation-origin" class="lab-help"></p><label class="lab-validation-set-label" for="validation-set-select">Golden set for every selected model<select id="validation-set-select" class="field"><option value="">Choose a saved set</option></select></label><div class="lab-inline-actions"><button type="button" id="validation-new-set" class="lab-text-button">Create or edit a set</button><button type="button" id="validation-refresh-sets" class="lab-text-button">Refresh saved sets</button></div><p id="validation-dataset" class="lab-validation-dataset"></p><p id="validation-plan" class="lab-help"></p><ul id="validation-blockers" class="validation-blockers" aria-label="Execution requirements"></ul><div class="lab-local-actions"><button id="validation-use-selected" type="button" class="button secondary">Use selected golden set</button><button id="validation-paste" type="button" class="button primary">Paste real outputs & grade</button><button id="validation-import" type="button" class="button secondary">Import harness results</button><button id="validation-live" type="button" class="button primary">Run exact model on this set</button><button id="validation-guest" type="button" class="button primary" hidden>Run first case · guest trial</button></div><p id="validation-status" class="lab-status" role="status" aria-live="polite"></p>`;
  $('evaluations-view').querySelector('.lab-page-heading').after(validationPanel);
  const measurement=node('section',undefined,'panel lab-measurement');measurement.id='lab-measurement';measurement.innerHTML=`<div class="lab-section-heading"><div><span class="eyebrow">MEASURE / BOUNDED LOAD PROFILE</span><h2>Observe the response distribution.</h2></div><span class="lab-count">Actual samples · explicit scope</span></div><p class="lab-help">Repeat one representative prompt against one fixed free endpoint. Inspect observed median/P95 and failed calls. This is a small diagnostic probe, not a capacity or SLA certification.</p><div class="lab-review-fields"><label for="measure-model">Exact endpoint<select id="measure-model" class="field"><option value="">Load the free catalog first</option></select></label><label for="measure-samples">Requested samples<input id="measure-samples" class="field" type="number" min="2" max="12" step="1" value="6"></label><label for="measure-concurrency">Concurrency cap<select id="measure-concurrency" class="field"><option value="1">1 request</option><option value="2">2 requests</option></select></label><label for="measure-qps">Target pacing ceiling (QPS)<input id="measure-qps" class="field" type="number" min="0.1" max="2" step="0.1" value="0.5"></label><label for="measure-max-tokens">Output-token cap<input id="measure-max-tokens" class="field" type="number" min="64" max="512" step="1" value="256"></label></div><label for="measure-prompt">Representative prompt<textarea id="measure-prompt" class="field" rows="3" maxlength="1500" placeholder="Use a real example from the intended workload."></textarea></label><p id="measure-plan" class="lab-help"></p><div class="lab-local-actions"><button id="measure-run" type="button" class="button primary">Run bounded timing probe</button><button id="measure-import" type="button" class="button secondary">Import observed samples</button><button id="measure-export" type="button" class="lab-text-button" disabled>Download raw timing evidence</button><input id="measure-import-file" type="file" accept=".json,application/json" hidden></div>${progressMarkup('measure')}<p id="measure-status" class="lab-status" role="status" aria-live="polite"></p><div id="measure-results"></div><div id="measure-evidence-controls" hidden><label for="measure-scope">Planning scope to associate with these samples (JSON)<textarea id="measure-scope" class="field" rows="6"></textarea></label><p class="lab-help">Output length is rounded from reported samples. Target QPS and the concurrency cap are recorded test settings, not proven sustainable load or concurrent end-user capacity. Unknown prompt token counts remain null. Review before accepting.</p><label class="lab-blind-toggle"><input id="measure-scope-accept" type="checkbox"> I reviewed this exact workload scope and the sample limitations.</label><button id="measure-apply" type="button" class="button primary">Review timing evidence in Select</button></div>`;$('playground-view').append(measurement);

  function notify(id, message, type = '') {
    const target = $(id); target.textContent = message || ''; target.className = `lab-status${type ? ' ' + type : ''}`;
  }
  function showError(id, error) {
    const detail = errorDetails(error);
    notify(id, [detail.message, detail.hint].filter(Boolean).join(' '), 'error');
  }
  function toast(message) { onToast(message); }
  const apiBase = () => String(getApiBase() || 'http://localhost:8000').replace(/\/$/, '');
  async function api(path, body, { timeout = 20000, base = apiBase() } = {}) {
    const controller = new AbortController(), timeoutId = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
      let data; try { data = await response.json(); } catch { throw Error('The API returned an unreadable response. Check the backend address in settings.'); }
      if (!response.ok) throw Object.assign(new Error(), errorDetails(data.detail || data.error || data), { http_status: response.status });
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw Error('The backend did not respond in time. Check its terminal, then retry.');
      if (error instanceof TypeError) throw Error('Backend offline. Start the included FastAPI server on port 8000, then check the connection.');
      throw error;
    } finally { clearTimeout(timeoutId); }
  }
  function nameFor(id) { return catalog.find(model => model.id === id)?.name || getComparisonModels().find(model => model.id === id)?.name || id || 'Unknown model'; }
  async function checkConnection() {
    $('lab-check').disabled = true; $('lab-connection').textContent = 'Checking backend…';
    try {
      connection = await api('/health', undefined, { timeout: 5000 });
      if (guestMode) {
        $('lab-connection').textContent = guestLiveEnabled()?'Guest live trial ready':'Guest mode';
        $('lab-connection').className = 'lab-connection warning';
        $('lab-notice').textContent = guestLiveEnabled()?`Guest trial: up to ${guestLimits().max_models} listed free models, ${guestLimits().max_prompt_chars} prompt characters and ${guestLimits().max_tokens} output tokens. ${guestLimits().per_network_daily_calls||3} provider calls per network per day, subject to the shared daily pool. No judges or cloud saves.`:'Guest mode: browse real endpoint listings and grade supplied answers locally. This host has not enabled live guest calls; sign in for hosted inference.';
        const limit=guestLiveEnabled()?guestLimits().max_prompt_chars:4000;$('lab-prompt').maxLength=limit;
        for(const option of $('lab-max-tokens').options)option.disabled=guestLiveEnabled()&&Number(option.value)>guestLimits().max_tokens;
        if(guestLiveEnabled()&&Number($('lab-max-tokens').value)>guestLimits().max_tokens)$('lab-max-tokens').value='300';
        const boundary=$('guest-mode-boundary');if(boundary)boundary.textContent=guestLiveEnabled()?'Guest live trial enabled. Choose one or two listed free endpoints and run your prompt. Local grading and dataset downloads also work without an account. Sign in for private history and judge-assisted benchmarks.':'Guest mode: local calculations, model discovery, versioned datasets and supplied-answer review work now. This host requires sign-in for live inference and private cloud saves.';
        await refreshDatasets(false);
        return;
      }
      $('lab-connection').textContent = connection.key_configured ? 'Backend connected' : 'Connected · key needed';
      $('lab-connection').className = `lab-connection ${connection.key_configured ? 'good' : 'warning'}`;
      $('lab-notice').textContent = connection.key_configured ? 'Free endpoints may be busy or rate limited. Each response shows its actual model, timing and reported usage.' : 'Catalog and dataset tools are available. Add OPENROUTER_API_KEY to backend/.env and restart the API before running models.';
      await refreshDatasets(false).catch(() => {});
    } catch (error) {
      connection = null; $('lab-connection').textContent = 'Backend offline'; $('lab-connection').className = 'lab-connection warning';
      $('lab-notice').textContent = error.message;
      if(guestMode)await refreshDatasets(false);else{$('eval-dataset').replaceChildren(new Option('Backend offline — use local review or check connection', '')); $('eval-dataset').disabled = true;}
    } finally { $('lab-check').disabled = false; updateSelection();$('lab-prompt-count').textContent=`${$('lab-prompt').value.length.toLocaleString()} / ${(guestLiveEnabled()?guestLimits().max_prompt_chars:4000).toLocaleString()}`; }
  }
  function enterPlayground() {
    if (!catalogAttempted) return refreshCatalog();
    return catalogRequest || Promise.resolve(catalogLoaded ? catalog : null);
  }
  function refreshCatalog() {
    if (catalogRequest) return catalogRequest;
    catalogAttempted = true; catalogBusy = true; catalogFailed = false;
    const epoch = catalogEpoch, base = apiBase();
    $('lab-load').disabled = true; $('lab-load').textContent = 'Loading free models…';
    $('lab-catalog-meta').textContent = 'Fetching public listings. No inference calls are made.';
    paintCatalog();
    catalogRequest = (async () => {
      try {
        const data = await api('/models', undefined, { timeout: 35000, base });
        if (epoch !== catalogEpoch) return null;
        if (!Array.isArray(data.models)) throw Error('The catalog did not return a model list.');
        catalog = data.models.filter(model => typeof model.id === 'string'); catalogLoaded = true;
        onCatalog(catalog, {fetched_at:data.fetched_at,stale:data.stale,count:data.count,source_url:data.source_url,catalog_sha256:data.catalog_sha256}); research?.updateCatalog();paintMeasurementChoices();
        const runnable = catalog.filter(executable), allowed = new Set(runnable.map(model => model.id));
        for (const id of selected) if (!allowed.has(id)) selected.delete(id);
        $('lab-catalog-meta').textContent = `${runnable.length} free text endpoints${data.stale ? ' · stale cached listing' : ' · public catalog'} · observed ${data.fetched_at||'date not supplied'}`;
        notify('lab-status', runnable.length ? 'Catalog ready. Choose one model to test or several to compare.' : 'No executable free endpoints are listed right now. Try refreshing later.');
        updateSelection(); return catalog;
      } catch (error) {
        if (epoch !== catalogEpoch) return null;
        catalogFailed = true;
        $('lab-catalog-meta').textContent = catalog.length ? 'Refresh failed. Showing last loaded listings.' : 'Catalog unavailable. Retry or check connection.';
        showError('lab-status', error); return null;
      } finally {
        if (epoch === catalogEpoch) {
          catalogBusy = false; catalogRequest = null; $('lab-load').disabled = false;
          $('lab-load').textContent = catalogFailed ? 'Retry loading catalog ↻' : 'Refresh model catalog ↻';
          $('lab-load').classList.toggle('primary', !catalogLoaded || catalogFailed); $('lab-load').classList.toggle('secondary', catalogLoaded && !catalogFailed);
          paintCatalog();
        }
      }
    })();
    return catalogRequest;
  }
  function paintCatalog() {
    const query = $('lab-search').value.trim().toLowerCase();
    const rows = catalog.filter(model => executable(model) && `${model.name} ${model.provider} ${model.id}`.toLowerCase().includes(query));
    const host = $('lab-models'); host.replaceChildren();
    if (!rows.length) {
      if (catalogBusy && !catalog.length) { const loading=node('div',undefined,'lab-catalog-loading'); loading.setAttribute('role','status'); loading.append(node('span',undefined,'catalog-spinner'),node('strong','Discovering free endpoints…'),node('p','Fetching model names and public pricing.')); for(let i=0;i<3;i++)loading.append(node('div',undefined,'catalog-skeleton'));host.append(loading);return; }
      const empty = node('div', undefined, 'lab-empty compact lab-start-state');
      empty.append(node('strong', catalogFailed && !catalog.length ? 'Could not load free models' : catalogLoaded ? 'No matching free models' : 'Find your first live model'), node('p', catalogFailed && !catalog.length ? 'Check the backend connection, then retry. The calculator still works offline.' : catalogLoaded ? 'Clear the search or refresh the catalog. Free endpoints can change.' : 'Load public listings, choose one or more free text models, then run a task. Fictional demo models cannot answer prompts.'));
      if (catalog.length && query) empty.append(button('Clear search',()=>{$('lab-search').value='';paintCatalog();},'button secondary compact'));
      else empty.append(button(catalogFailed ? 'Retry catalog' : 'Browse live model catalog',refreshCatalog,'button primary compact'));
      host.append(empty); return;
    }
    for (const model of rows.slice(0, 150)) {
      const option = node('label', undefined, `lab-model-option${selected.has(model.id) ? ' is-selected' : ''}`), check = node('input');
      check.type = 'checkbox'; check.checked = selected.has(model.id); check.disabled = Boolean(activeJob) || (!check.checked && selected.size >= 6);
      check.addEventListener('change', () => { check.checked ? selected.add(model.id) : selected.delete(model.id); paintCatalog(); updateSelection(); });
      const details = node('span', undefined, 'lab-model-name'); details.append(node('strong', model.name || model.id), node('small', model.id));
      option.append(check, details, node('span', model.is_router ? 'Router' : 'Free', 'lab-free-label')); host.append(option);
    }
    if (rows.length > 150) host.append(node('p', `${rows.length - 150} more matches. Refine your search.`, 'lab-help'));
  }
  function updateSelection() {
    $('lab-selection-count').textContent = `${selected.size} / 6`;
    $('lab-run').textContent = selected.size > 1 ? 'Compare answers →' : 'Run prompt →';
    $('lab-evaluate').textContent = selected.size > 1 ? 'Compare + judge' : 'Run + judge';
    $('lab-call-plan').textContent = selected.size ? `${selected.size} generation ${selected.size === 1 ? 'call' : 'calls'} · up to ${selected.size * (1+(research?.judgeCount()||1))} calls with judging · Free endpoints only` : 'Select at least one model to run.';
    if(guestLiveEnabled())$('lab-call-plan').textContent=`Guest live trial · ${selected.size} of ${guestLimits().max_models} models selected · up to ${guestLimits().max_tokens} output tokens per model · no judge calls`;
    if(selected.size){const input=Math.ceil($('lab-prompt').value.length/4),output=Number($('lab-max-tokens').value||600);const rows=catalog.filter(m=>selected.has(m.id));const complete=rows.every(m=>Number.isFinite(m.input_price_per_million)&&Number.isFinite(m.output_price_per_million));const cost=rows.reduce((sum,m)=>sum+input/1e6*(m.input_price_per_million||0)+output/1e6*(m.output_price_per_million||0)+(m.request_price_usd||0),0);$('lab-call-plan').textContent+=` · ${complete?'Listed generation estimate $'+cost.toFixed(6):'Generation cost unknown'} (rough ${input} input tokens, up to ${output} output per model; excludes judge, tools and retries).`; }
    const chips = $('lab-selected-chips'), benchChips = $('eval-model-names'); chips.replaceChildren(); benchChips.replaceChildren();
    for (const id of selected) {
      const chip = node('span', undefined, 'lab-chip'), remove = button('×', () => { selected.delete(id); paintCatalog(); updateSelection(); }, 'lab-chip-remove');
      remove.setAttribute('aria-label', 'Remove ' + nameFor(id)); remove.disabled = Boolean(activeJob); chip.append(node('span', nameFor(id)), remove); chips.append(chip); benchChips.append(node('span', nameFor(id), 'lab-chip'));
    }
    if (!selected.size) benchChips.append(node('p', 'Choose models in Playground first.', 'lab-help'));
    updateControls();
  }
  async function importSelection() {
    if (activeJob) return;
    const comparisonModels = getComparisonModels();
    if (comparisonModels.some(model => !model.demo) && !catalog.length) await refreshCatalog();
    const available = new Set(catalog.filter(executable).map(model => model.id));
    const ids = comparisonModels.filter(model => !model.demo && available.has(model.id)).map(model => model.id).slice(0, 6);
    if (!ids.length) { selected.clear(); paintCatalog(); updateSelection(); const message = 'Your comparison has no executable free models. Example candidates cannot answer prompts; choose real endpoints from the catalog.'; notify('lab-status', message, 'error'); toast(message); return; }
    selected = new Set(ids); paintCatalog(); updateSelection(); notify('lab-status', `Imported ${ids.length} real ${ids.length === 1 ? 'model' : 'models'} from comparison.`);
  }
  async function openWithModel(model) {
    if (activeJob) { toast('Wait for the active run or stop it first.'); return false; }
    if (!model || model.demo || String(model.id).startsWith('demo/')) {
      const message = `${model?.name || 'This candidate'} is an illustrative calculator model. Choose a real free endpoint from the catalog to test a prompt.`;
      $('lab-notice').textContent = message; notify('lab-status', message); toast(message); return false;
    }
    if (!catalog.some(item => item.id === model.id)) await refreshCatalog();
    const real = catalog.find(item => item.id === model.id);
    if (!real || !executable(real)) { const message = 'This model is not an executable free text endpoint. Select a free variant in Playground.'; notify('lab-status', message, 'error'); toast(message); return false; }
    if (selected.size >= 6 && !selected.has(real.id)) { toast('Remove a model before adding another. The limit is six.'); return false; }
    selected.add(real.id); paintCatalog(); updateSelection(); $('lab-prompt').focus(); return true;
  }
  function updateControls() {
    paintMeasurementPlan();paintValidation();
    const busy = Boolean(activeJob), canRun = (!guestMode||guestLiveEnabled()) && selected.size > 0 && selected.size <= (guestLiveEnabled()?guestLimits().max_models:6) && !busy;
    $('lab-run').disabled = !canRun; $('lab-evaluate').disabled = guestMode || !canRun; $('lab-prompt').disabled = busy; $('lab-max-tokens').disabled = busy;
    for (const id of ['lab-import-selection', 'lab-clear-selection', 'eval-use-comparison', 'decision-local', 'decision-ai', 'decision-route']) $(id).disabled = busy;
    if (guestMode) { $('decision-ai').disabled = true; $('eval-save').disabled = saving; $('eval-save').textContent=saving?'Saving…':'Save in this browser →'; $('eval-refresh').disabled = false; }
    $('lab-export').disabled = !lastRun; $('bench-export').disabled = !lastBenchmark;
    updateBenchmarkPlan();
  }
  function metric(label, value) { const cell = node('div', undefined, 'lab-metric'); cell.append(node('span', label), node('strong', value)); return cell; }
  function responseCard(row, id, judging, running) {
    const card = node('article', undefined, 'lab-response-card');
    const header = node('header', undefined, 'lab-response-header'), title = node('div'); title.append(node('h3', nameFor(id)), node('span', id, 'lab-model-id'));
    const pending = !row || row.streaming === true, success = row?.success === true;
    header.append(title, node('span', pending ? (running ? 'Running' : 'Stopped') : success ? 'Answered' : 'Failed', `lab-result-tag ${pending ? 'pending' : success ? 'good' : 'error'}`)); card.append(header);
    if (pending) {
      if (row?.streaming && row.answer) { card.append(node('p', running ? 'Streaming live…' : 'Partial answer (run stopped)', 'lab-result-notice'), renderAnswer(row.answer)); return card; }
      if (running) { const skeleton = node('div', undefined, 'lab-answer-pending'); skeleton.append(node('span', '', 'lab-spinner'), node('p', 'Waiting for the model’s response…')); for (let i = 0; i < 3; i++) skeleton.append(node('span', '', 'lab-skeleton-line')); card.append(skeleton); }
      else card.append(node('p', 'No complete answer arrived before this run stopped.', 'lab-result-notice'));
      return card;
    }
    if (!success) {
      const error = errorDetails(row.error_details || row.error), box = node('div', undefined, 'lab-error-box');
      box.append(node('strong', error.code ? error.code.replace(/_/g, ' ') : 'Request failed'), node('p', error.message)); if (error.hint) box.append(node('p', error.hint));
      if (error.retry_after) box.append(node('small', `Try again after ${error.retry_after} seconds.`)); card.append(box); return card;
    }
    if (row.model && row.model !== id) card.append(node('p', 'Resolved model: ' + row.model, 'lab-resolved-model'));
    const metrics = node('div', undefined, 'lab-response-metrics'); metrics.append(metric('Response', seconds(row.latency_seconds)), metric('Input / output', `${number(row.input_tokens)} / ${number(row.output_tokens)}`), metric('Reported cost', money(row.cost))); if (finite(row.ttft_ms)) metrics.append(metric('First visible text', number(row.ttft_ms) + ' ms')); if (finite(row.reported_tokens_per_second)) metrics.append(metric('Output tokens / wall second', number(row.reported_tokens_per_second))); card.append(metrics);
    if (row.truncated || row.finish_reason === 'length') card.append(node('p', 'Output limit reached. Increase the token limit for a longer answer.', 'lab-result-notice'));
    card.append(renderAnswer(row.answer));
    const footer = node('footer', undefined, 'lab-response-footer');
    const copy = button('Copy answer', async () => { copy.textContent = await copyText(row.answer || '') ? 'Copied ✓' : 'Copy unavailable'; }, 'lab-text-button'); footer.append(copy); card.append(footer);
    if (judging || row.evaluation_status) {
      const evaluation = node('div', undefined, 'lab-judge'), score = row.quality_score, scored = row.evaluation_status === 'completed' && finite(score);
      const label = node('div', undefined, 'lab-judge-heading'); label.append(node('strong', 'AI judge'), node('span', scored ? number(score) + ' / 100' : running && success ? 'Judging…' : 'Score unavailable')); evaluation.append(label);
      if (scored) {
        for (const [key, title] of [['correctness', 'Correctness'], ['relevance', 'Relevance'], ['completeness', 'Completeness'], ['clarity', 'Clarity'], ['instruction_following', 'Instructions']]) {
          const value = row.evaluation?.[key]; if (!finite(value)) continue;
          const track = node('div', undefined, 'lab-criterion'), fill = node('span'); fill.style.width = Math.max(0, Math.min(100, value * 10)) + '%'; const bar = node('span', undefined, 'lab-criterion-track'); bar.append(fill); track.append(node('span', title), bar, node('span', number(value) + '/10')); evaluation.append(track);
        }
        if (row.evaluation?.reasoning) evaluation.append(node('p', row.evaluation.reasoning));
        evaluation.append(node('small', 'Subjective score · Judge: ' + (row.evaluation?.judge_model || 'Unknown')));
        const judges=row.evaluation?.judge_evaluations;if(judges?.length){const detail=node('details',undefined,'lab-judge-detail');detail.append(node('summary',`${judges.length} judge readings · inspect disagreement`));for(const reading of judges)detail.append(node('p',`${reading.judge_model||reading.judge_requested_model}: ${number(reading.quality_score)}/100 · ${reading.reasoning||''}`));if(row.evaluation.judge_score_range)detail.append(node('small',`Observed judge range ${number(row.evaluation.judge_score_range.low)}–${number(row.evaluation.judge_score_range.high)}. This is disagreement, not a confidence interval.`));evaluation.append(detail);}
      } else {
        const error = errorDetails(row.evaluation_error_details || row.evaluation_error);
        evaluation.append(node('p', running ? 'The answer is ready. Waiting for evaluation.' : row.evaluation_status === 'skipped' ? 'Evaluation was skipped.' : error.message));
        if (!running && error.hint) evaluation.append(node('p', error.hint));
      }
      card.append(evaluation);
    }
    return card;
  }
  function renderResponses(rows, ids, kind, running) {
    const signature = JSON.stringify({ rows, ids, kind, running }); if (signature === responseSignature) return; responseSignature = signature;
    const byId = new Map(rows.map(row => [row.requested_model || row.model, row])), host = $('lab-results'); host.replaceChildren();
    for (const id of ids) host.append(responseCard(byId.get(id), id, kind === 'evaluate', running));
  }
  function elapsed(start) { const value = Math.max(0, Math.floor((Date.now() - start) / 1000)); return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${String(value % 60).padStart(2, '0')}s`; }
  function showProgress(scope, job) {
    $(scope + '-progress').hidden = false; $(scope + '-phase').textContent = job.phase || 'Starting requests…';
    const completed = Number(job.completed_calls) || 0, total = Number(job.total_calls) || 0;
    $(scope + '-calls').textContent = total ? `${completed} / ${total} calls completed` : 'Preparing requests';
    $(scope + '-bar').style.width = (total ? Math.min(100, completed / total * 100) : 0) + '%';
    $(scope + '-progress').classList.toggle('is-indeterminate', !completed && !terminal(job.status));
    $(scope + '-cancel').disabled = !activeJob?.id || Boolean(job.cancel_requested);
  }
  async function cancelJob() {
    if (!activeJob?.id) return;
    const current = activeJob; $(current.scope + '-cancel').disabled = true;
    try {
      const job = await api(`/jobs/${encodeURIComponent(current.id)}/cancel`, {}, { base: current.base });
      if (activeJob === current) { showProgress(current.scope, job); if (current.disconnected) await monitorJob(current, job); }
    } catch (error) { showError(current.scope + '-status', error); $(current.scope + '-cancel').disabled = false; }
  }
  function clearRun(current) {
    if (activeJob !== current) return;
    current.events?.close(); clearInterval(timer); timer = null; activeJob = null; $(current.scope + '-progress').hidden = true; $(current.scope + '-resume').hidden = true; updateControls(); paintCatalog();
  }
  async function monitorJob(current, firstJob) {
    const version = ++pollVersion; current.disconnected = false; $(current.scope + '-resume').hidden = true;
    let job = firstJob, failures = 0;
    current.events?.close();
    let pushed = null, wake = null;
    if (typeof EventSource !== 'undefined' && current.id) {
      const events = new EventSource(current.base + '/jobs/' + encodeURIComponent(current.id) + '/events'); current.events = events;
      events.onmessage = event => { try { pushed = JSON.parse(event.data); wake?.(); } catch {} };
      events.onerror = () => { events.close(); current.events = null; wake?.(); };
    }
    try {
      while (activeJob === current && version === pollVersion) {
        if (job) {
          showProgress(current.scope, job); current.onProgress?.(job);
          if (terminal(job.status)) {
            current.onResult?.(job.result || { results: job.results || [], partial: true }, job);
            if (job.status === 'failed') showError(current.scope + '-status', job.error);
            else if (job.status === 'cancelled') notify(current.scope + '-status', 'Run stopped. Finished responses are retained.');
            else if (job.result?.run_status === 'failed') notify(current.scope + '-status', 'Run finished, but no complete results succeeded. Review the model errors below.', 'error');
            else if (job.result?.run_status === 'awaiting_review') notify(current.scope + '-status', 'Generation finished. Human-review cases are ready below; unreviewed answers are not assigned a score.');
            else if (job.result?.run_status === 'partial') notify(current.scope + '-status', 'Finished with partial results. Missing evaluations are not scored as zero.');
            else notify(current.scope + '-status', 'Finished in ' + elapsed(current.started) + '.', 'success');
            clearRun(current); return;
          }
        }
        if (current.events && !pushed) { await Promise.race([new Promise(resolve => { wake = resolve; }), wait(1500)]); wake = null; }
        else if (!pushed) await wait(850);
        if (pushed) { job = pushed; pushed = null; continue; }
        try { job = await api('/jobs/' + encodeURIComponent(current.id), undefined, { base: current.base, timeout: 10000 }); failures = 0; }
        catch (error) {
          failures++;
          $(current.scope + '-phase').textContent = 'Reconnecting to progress updates…';
          if (failures >= 3) throw error;
          job = null;
        }
      }
    } catch (error) {
      if (activeJob !== current || version !== pollVersion) return;
      current.events?.close(); current.disconnected = true; $(current.scope + '-resume').hidden = false;
      $(current.scope + '-phase').textContent = 'Progress connection lost';
      $(current.scope + '-progress').classList.remove('is-indeterminate');
      notify(current.scope + '-status', error.message + ' The server may still be running. Reconnect to progress or stop the run before starting another.', 'error');
    }
  }
  async function runJob(kind, payload, scope, onProgress, onResult, endpoint='/jobs') {
    if (guestMode) { notify(scope + '-status', 'Sign in to run live AI.', 'error'); return; }
    if (activeJob) { notify(scope + '-status', 'Another operation is active. Stop it or wait for it to finish.', 'error'); return; }
    const current = { id: null, kind, scope, started: Date.now(), base: apiBase(), onProgress, onResult, disconnected: false }; activeJob = current; updateControls(); paintCatalog();
    notify(scope + '-status', ''); showProgress(scope, { phase: 'Starting requests…', status: 'queued' }); $(scope + '-elapsed').textContent = '0s';
    timer = setInterval(() => $(scope + '-elapsed').textContent = elapsed(current.started), 1000);
    try { const job = await api(endpoint, endpoint==='/jobs'?{ kind, payload }:payload, { base: current.base }); current.id = job.id;lastHostedJobId=job.id; await monitorJob(current, job); }
    catch (error) { showError(scope + '-status', error); current.onResult?.({ results: [], error: error.message }, { status: 'failed' }); clearRun(current); }
  }
  async function runPrompt(judge) {
    const ids = [...selected], prompt = $('lab-prompt').value.trim();
    if (!ids.length) { notify('lab-status', 'Choose at least one model.', 'error'); return; }
    if (!prompt) { notify('lab-status', 'Write a prompt first.', 'error'); $('lab-prompt').focus(); return; }
    let judgeIds=[];try{if(judge)judgeIds=research?.judgeIds()||[];}catch(e){showError('lab-status',e);return;}
    if(guestMode){if(judge){notify('lab-status','Live judging requires sign-in. Human and exact review work locally.','error');return;}await runGuestPrompt(ids,prompt);return;}
    const kind = judge ? 'evaluate' : 'compare'; lastRun = { kind, ids, prompt, results: [] }; responseSignature = '';
    $('lab-results-caption').textContent = ids.length === 1 ? 'Single-model test · waiting for one response' : `${ids.length} selected endpoints · the same prompt sent to each`;
    renderResponses([], ids, kind, true);
    await runJob(kind, { model_ids: ids, prompt, max_tokens: Number($('lab-max-tokens').value), stream: true, ...(judgeIds.length?{judge_model_ids:judgeIds}:{}) }, 'lab', job => {
      lastRun.results = job.results || []; renderResponses(lastRun.results, ids, kind, !terminal(job.status));
    }, (data, job) => {
      lastRun = { ...lastRun, ...data }; renderResponses(data.results || [], ids, kind, false);
      const good = (data.results || []).filter(row => row.success).length, failed = (data.results || []).filter(row => !row.success).length;
      $('lab-results-caption').textContent = `${good} ${good === 1 ? 'answer' : 'answers'} ready · ${failed} failed${judge ? ' · Scores are subjective judge evaluations' : ''}`;
      if (data.comparison_warning) $('lab-results-caption').textContent += ' · ' + data.comparison_warning;
      if (data.winner) $('lab-results-caption').textContent += ' · Highest judged score: ' + nameFor(data.winner.requested_model || data.winner.model);
      if (job.status === 'failed' && data.error) notify('lab-status', data.error, 'error');
    });
  }

  async function runGuestPrompt(ids,prompt){
    if(!guestLiveEnabled()){notify('lab-status','This host has not enabled live guest calls. Use local review or sign in for hosted inference.','error');return;}
    const limits=guestLimits(),maxTokens=Number($('lab-max-tokens').value);
    if(activeJob)return;
    if(ids.length>limits.max_models||prompt.length>limits.max_prompt_chars||maxTokens>limits.max_tokens){notify('lab-status',`Guest trial limits: ${limits.max_models} models, ${limits.max_prompt_chars} prompt characters and ${limits.max_tokens} output tokens. Reduce the request first.`,'error');return;}
    const current={id:null,scope:'lab',kind:'guest_compare',started:Date.now(),base:apiBase()};activeJob=current;updateControls();paintCatalog();lastRun={kind:'guest_compare',ids,prompt,results:[],source:'guest_live_trial'};responseSignature='';renderResponses([],ids,'compare',true);
    $('lab-results-caption').textContent='Live guest trial · no streaming or judging · responses appear when the bounded request completes';
    notify('lab-status','');showProgress('lab',{status:'running',phase:'Calling selected free endpoints…',completed_calls:0,total_calls:ids.length});$('lab-elapsed').textContent='0s';timer=setInterval(()=>$('lab-elapsed').textContent=elapsed(current.started),1000);
    try{const data=await api('/guest/compare',{model_ids:ids,prompt,max_tokens:maxTokens},{timeout:90000});lastRun={...lastRun,...data};renderResponses(data.results||[],ids,'compare',false);const complete=(data.results||[]).filter(r=>r.success).length;$('lab-results-caption').textContent=`${complete} of ${ids.length} live guest responses completed. Actual provider usage is shown; this run is not saved to an account.`;notify('lab-status',complete?`Guest trial completed in ${elapsed(current.started)}.`:'No endpoint completed this request. Review individual errors; unavailable responses are not fabricated.',complete?'success':'error');}
    catch(error){showError('lab-status',error);renderResponses([],ids,'compare',false);$('lab-results-caption').textContent='Guest trial unavailable. The local calculator and supplied-answer review still work.';}
    finally{clearRun(current);}
  }

  function renumberCases() {
    const rows = [...$('eval-cases').children]; rows.forEach((row, index) => row.querySelector('.lab-case-title').textContent = `Case ${String(index + 1).padStart(2, '0')}`);
    $('eval-case-count').textContent = `${rows.length} / ${MAX_EDITOR_CASES} cases`; $('eval-add-case').disabled = rows.length >= MAX_EDITOR_CASES;
  }
  function addCase(prompt = '', reference = '', grading = 'judge') {
    if ($('eval-cases').children.length >= MAX_EDITOR_CASES) return;
    const row = node('article', undefined, 'lab-case'), heading = node('div', undefined, 'lab-case-heading'); heading.append(node('strong', '', 'lab-case-title'), button('Remove', () => {
      if ($('eval-cases').children.length > 1) row.remove(); else row.querySelectorAll('textarea').forEach(field => field.value = ''); renumberCases();
    }, 'lab-text-button'));
    row.append(heading);
    for (const [key, labelText, value, placeholder] of [['prompt', 'Question', prompt, 'What should the model answer?'], ['reference', 'Reference answer', reference, 'What must a correct answer include?']]) {
      const label = node('label', labelText), field = node('textarea'); field.className = 'field'; field.rows = 2; field.maxLength = 4000; field.value = value; field.dataset.caseField = key; field.placeholder = placeholder; label.append(field); row.append(label);
    }
    const gradeLabel=node('label','Grading method'), grade=node('select'); grade.className='field'; grade.dataset.caseField='grading'; grade.append(new Option('AI judge — semantic response','judge'),new Option('Exact text match — deterministic','exact'),new Option('Human review — no judge calls','human')); grade.value=['exact','human','judge'].includes(grading)?grading:'judge'; gradeLabel.append(grade); row.append(gradeLabel);
    $('eval-cases').append(row); renumberCases();
  }
  function readDataset() {
    const name = $('eval-name').value.trim(); if (!name) throw Error('Give your dataset a name.');
    const cases = [...$('eval-cases').children].map((row, index) => {
      const prompt = row.querySelector('[data-case-field="prompt"]').value.trim(), reference = row.querySelector('[data-case-field="reference"]').value.trim();
      if (!prompt || !reference) throw Error(`Case ${index + 1} needs both a question and a reference answer.`); return { prompt, reference, grading: row.querySelector('[data-case-field="grading"]').value || 'judge' };
    }); return { name, cases };
  }
  function fillCases(rows) { if(rows.length>MAX_EDITOR_CASES)throw Error(`The visual editor supports ${MAX_EDITOR_CASES} cases. Use the saved set or a completed-run import without truncating it.`); $('eval-cases').replaceChildren(); rows.forEach(row => addCase(row.prompt, row.reference, row.grading)); }
  function importJSON() {
    const raw = $('eval-json').value.trim(); let value;
    try { value = JSON.parse(raw); } catch { notify('eval-import-status', 'That is not valid dataset JSON. Put plain questions in the Question fields above, or paste an array of {"prompt":"…","reference":"…"} objects.', 'error'); return; }
    const cases = Array.isArray(value) ? value : value?.cases;
    if (!Array.isArray(cases) || !cases.length || cases.length > MAX_EDITOR_CASES || cases.some(row => !row || typeof row.prompt !== 'string' || typeof row.reference !== 'string' || !row.prompt.trim() || !row.reference.trim() || row.prompt.length > 4000 || row.reference.length > 4000)) { notify('eval-import-status', `Use 1–${MAX_EDITOR_CASES} cases. Every case needs non-empty prompt and reference strings of up to 4,000 characters.`, 'error'); return; }
    fillCases(cases); if (typeof value.name === 'string') $('eval-name').value = value.name.slice(0, 100);datasetEditingId=null;
    notify('eval-import-status', 'Imported into the editor. Review the cases, then save.', 'success');
  }
  async function refreshDatasets(show = true, selectId) {
    try {
      const data = guestMode ? localSets() : await api('/datasets'); datasets = Array.isArray(data) ? data : data.datasets;
      if (!Array.isArray(datasets)) throw Error('The API did not return a dataset list.');
      const select = $('eval-dataset'), current = selectId || select.value; select.replaceChildren();
      if (!datasets.length) { select.append(new Option('No saved datasets — save your first set', '')); select.disabled = true; }
      else { select.append(new Option('Choose a saved dataset', '')); datasets.forEach(dataset => select.append(new Option(`${dataset.name} · v${dataset.version||1} · ${dataset.cases.length} cases${dataset.local?' · browser':''}`, dataset.id))); select.disabled = false; if (datasets.some(item => item.id === current)) select.value = current; else if (datasets.length === 1) select.value = datasets[0].id; }
      renderDatasetPreview(); if (show) notify('eval-status', datasets.length ? `${datasets.length} saved ${datasets.length === 1 ? 'dataset' : 'datasets'} loaded.` : 'No datasets saved yet.');
    } catch (error) {
      if (show) showError('eval-status', error);
      if (!datasets.length) { $('eval-dataset').replaceChildren(new Option('Could not load datasets — check backend and refresh', '')); $('eval-dataset').disabled = true; }
      throw error;
    }
  }
  function currentDataset() { return datasets.find(dataset => dataset.id === $('eval-dataset').value); }
  function renderDatasetPreview() {
    const dataset = currentDataset(), host = $('eval-preview'); host.replaceChildren(); $('eval-edit-selected').disabled = !dataset;
    if (dataset) { host.append(node('p',`Version ${dataset.version||1} · ${dataset.created_at||'date not supplied'}${dataset.parent_id?' · child of '+dataset.parent_id:''}`,'lab-help'));const provenance=node('details');provenance.append(node('summary','Dataset fingerprint & lineage'),node('p','Dataset: '+dataset.id),node('p','Lineage: '+(dataset.lineage_id||dataset.id)),node('p','SHA-256: '+(dataset.content_sha256||'Not available in this browser context')));host.append(provenance); const list = node('ol'); dataset.cases.slice(0, 3).forEach(row => list.append(node('li', row.prompt))); host.append(list); if (dataset.cases.length > 3) host.append(node('small', `+ ${dataset.cases.length - 3} more cases`)); }
    updateBenchmarkPlan();paintValidation();
  }
  function updateBenchmarkPlan() {
    $('benchmark-call-limit').textContent=`Host limit: ${benchmarkLimit()} provider calls per run. Account/global remaining quotas are checked by the server before execution. This setting never increases automatically.`;
    const dataset = currentDataset(), count = selected.size, cases = dataset?.cases.length || 0, calls = datasetCalls(dataset)*count;
    $('eval-plan').textContent = guestMode ? 'Guest mode: save versioned sets in this browser and grade supplied answers below. Sign in for hosted inference and private run history.' : !dataset ? 'Save and select an evaluation set.' : !count ? 'Choose real models in Playground to continue.' : calls > benchmarkLimit() ? `${cases} cases × ${count} models = up to ${calls} calls. Use fewer cases or models to stay within ${benchmarkLimit()}.` : `${cases} cases × ${count} models = up to ${calls} provider calls`;
    $('eval-run').disabled = guestMode || !dataset || !count || calls > benchmarkLimit() || Boolean(activeJob) || !research?.canWriteScope();
  }
  async function saveDataset() {
    if (saving) return;
    try {
      const data = readDataset(); saving = true; $('eval-save').disabled = true; $('eval-save').textContent = 'Saving…';
      let saved;
      if(guestMode){
        const rows=localSets(),parent=rows.find(d=>d.id===datasetEditingId),now=new Date().toISOString();
        if(rows.length>=24)throw Error('This browser already holds 24 dataset versions. Export them and use Clear local datasets to free space.');
        const id='local-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
        const bytes=new TextEncoder().encode(JSON.stringify(data));
        const digest=globalThis.crypto?.subtle?await crypto.subtle.digest('SHA-256',bytes):null;
        saved={...data,id,local:true,created_at:now,parent_id:parent?.id||null,lineage_id:parent?.lineage_id||parent?.id||id,version:parent?parent.version+1:1,content_sha256:digest?[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join(''):null};
        localStorage.setItem(localDatasetKey,JSON.stringify([...rows,saved]));
      }else saved = await api(datasetEditingId?'/datasets/'+encodeURIComponent(datasetEditingId)+'/versions':'/datasets',data);
      datasetEditingId=saved.id;if(validation)validation.dataset=saved;await refreshDatasets(false, saved.id);paintValidation();
      notify('eval-status', `Saved “${saved.name}” v${saved.version||1}${guestMode?' in this browser; no provider call or cloud upload':''}. It is selected for your next benchmark.`, 'success');
    } catch (error) { showError('eval-status', error); }
    finally { saving = false; $('eval-save').disabled = false; $('eval-save').textContent = guestMode?'Save in this browser →':'Save new version →'; }
  }
  function renderBenchmark(data) {
    showEvaluationStep('review');const output=$('evaluations-view').querySelector('.lab-benchmark-output');if(output)output.hidden=false;
    if(validation&&!data.validation_context){const set=validationDataset(),sameSet=set?.cases?.length===data.cases?.length&&(!set.id||!data.dataset_id||set.id===data.dataset_id)&&(!set.version||!data.dataset_version||set.version===data.dataset_version)&&set.cases.every((c,i)=>c.prompt===data.cases[i].prompt&&c.reference===data.cases[i].reference&&(c.grading||'judge')===(data.cases[i].grading||'judge'));if(sameSet&&(!set.content_sha256||!data.dataset_sha256||set.content_sha256===data.dataset_sha256)&&data.summary?.length&&data.summary.every(r=>validationModels().some(m=>m.id===r.model)))data={...data,validation_context:validationContext()};}
    lastBenchmark = data; $('bench-export').disabled = false; if(!data.partial)research?.setRun(data);
    const host = $('bench-results'); host.replaceChildren();
    if (!data.summary?.length) { host.append(node('div', 'No complete benchmark summary yet. Finished case responses will appear while the run progresses.', 'lab-empty compact')); return; }
    for (const row of data.summary) {
      const card = node('article', undefined, 'lab-benchmark-card'), top = node('div', undefined, 'lab-section-heading');
      top.append(node('h3', nameFor(row.model)), node('span', `${row.completed} / ${row.total} graded`, 'lab-count')); card.append(top);
      if(row.latency_measurements){const m=row.latency_measurements,d=node('details',undefined,'lab-measurement-detail');d.append(node('summary','Observed latency conditions'),node('p',`${m.n||0} response samples · mean ${seconds(m.mean_seconds)} · median ${seconds(m.p50_seconds)} · observed P95 ${seconds(m.p95_seconds)}`),node('p',`Measured ${m.observed_at||data.created_at||'date not supplied'} · dataset v${m.dataset_version||data.dataset_version||'unknown'}`),node('p',`Observed input tokens: ${number(m.mean_input_tokens)} mean; output: ${number(m.mean_output_tokens)} mean. Includes client network time. Parallel candidate calls are capped, not a production load test.`),node('p','Small-sample percentiles do not establish a production tail-latency SLA. These response timings must not be converted to generation speed by dividing output tokens by total time.'));card.append(d);}
      const value = node('div', undefined, 'lab-benchmark-score'); value.append(node('strong', number(row.mean_quality)), node('span', '/ 100 mean grade')); card.append(value);
      const metrics = node('div', undefined, 'lab-response-metrics'); metrics.append(metric('Mean response', seconds(row.mean_latency)), metric('Generation', money(row.generation_cost)), metric('Judge', money(row.judge_cost))); if (finite(row.mean_ttft_ms)) metrics.append(metric('Mean first text', number(row.mean_ttft_ms)+' ms')); if (row.exact_cases) metrics.append(metric('Exact matches', row.exact_correct+'/'+row.exact_cases),metric('Cost / exact correct',money(row.cost_per_correct))); card.append(metrics); if (!data.partial && evaluationEvidenceSummary(data,row.model).can_apply) card.append(button('Apply evidence in Select',()=>onBenchmarkEvidence(row,data),'button secondary lab-small'));
      if (!row.eligible_for_ranking) card.append(node('p', 'Incomplete evaluation or human review pending — excluded from the final ranking.', 'lab-result-notice'));
      const detail = node('details', undefined, 'lab-case-results'); detail.append(node('summary', 'Inspect case results'));
      for (const [index, sample] of (data.cases || []).entries()) {
        const result = sample.results?.find(item => item.requested_model === row.model); if (!result) continue;
        const item = node('article'); item.append(node('h4', `Case ${index + 1} · ${sample.prompt}`));
        if (!result.success) { const error = errorDetails(result.error_details || result.error); item.append(node('p', [error.message, error.hint].filter(Boolean).join(' '))); }
        else { item.append(node('p', 'Grade: ' + number(result.quality_score) + ' · ' + (result.evaluation_status || 'Not judged'))); if (result.evaluation_error) item.append(node('p', errorDetails(result.evaluation_error).message)); item.append(renderAnswer(result.answer));if(result.evaluation?.judge_evaluations?.length){const jd=node('details',undefined,'lab-judge-detail');jd.append(node('summary','Individual judge scores and reasons'));for(const j of result.evaluation.judge_evaluations)jd.append(node('p',`${j.judge_model||j.judge_requested_model}: ${number(j.quality_score)}/100 · ${j.reasoning||''}`));jd.append(node('small','Judge disagreement is not a confidence interval.'));item.append(jd);} }
        detail.append(item);
      }
      card.append(detail); host.append(card);
    }
    const winner = data.rankings?.[0]; $('bench-caption').textContent = winner ? `Highest complete grade: ${nameFor(winner.model)}. ${data.fixture?'Fictional fixture. ':''}${data.source?'Supplied evidence. ':''}${data.subset_note||''} Mixed grades are not accuracy; intervals and paired comparisons appear below.` : data.partial ? 'Run in progress or incomplete. Only fully evaluated models enter the final ranking.' : 'No model completed every evaluation. Review the case results.';
  }
  function partialBenchmark(rows, dataset, ids) {
    const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    return { partial: true, dataset_name: dataset.name, rankings: [], summary: ids.map(id => { const values = rows.filter(row => row.requested_model === id), judged = values.filter(row => row.evaluation_status === 'completed'); return { model: id, completed: judged.length, total: dataset.cases.length, mean_quality: mean(judged.map(row => row.quality_score).filter(finite)), mean_latency: mean(values.filter(row => row.success).map(row => row.latency_seconds).filter(finite)), generation_cost: null, judge_cost: null, eligible_for_ranking: false }; }), cases: dataset.cases.map((sample, index) => ({ ...sample, results: rows.filter(row => row.case_index === index) })) };
  }
  async function runBenchmark({validationOnly=false}={}) {
    const dataset=validationOnly?validationDataset():currentDataset(),ids=validationOnly?validationModels().map(m=>m.id):[...selected],calls=datasetCalls(dataset)*ids.length;
    if(!dataset||!ids.length)return;if(calls>benchmarkLimit()){notify('validation-status',`${calls} calls exceed the ${benchmarkLimit()}-call run limit. Choose fewer cases/models or paste completed outputs; the shortlist was not reduced automatically.`,'error');return;}
    if(validationOnly&&(guestMode||!research?.canWriteScope()||!dataset.id||dataset.local||ids.some(id=>!catalog.some(m=>m.id===id&&executable(m)&&!m.is_router&&id!=='openrouter/free')))){notify('validation-status','This exact shortlist cannot run in the current workspace. Use actual supplied outputs or choose an authorized workspace; no IDs were substituted.','error');return;}
    let judgeIds=[];try{judgeIds=research?.judgeIds()||[];}catch(e){showError('bench-status',e);return;}
    const context=validationOnly?validationContext():null,previous=lastBenchmark;
    await runJob('benchmark',{dataset_id:dataset.id,model_ids:ids,team_id:research?.teamId()||null,max_tokens:Number($('lab-max-tokens').value),stream:true,...(judgeIds.length?{judge_model_ids:judgeIds}:{})},'bench',job=>renderBenchmark({...partialBenchmark(job.results||[],dataset,ids),...(context?{validation_context:context}:{})}),(data,job)=>renderBenchmark({...(data.summary?data:partialBenchmark(job.results||[],dataset,ids)),...(context?{validation_context:context}:{})}));
    return lastBenchmark!==previous&&!lastBenchmark?.partial;
  }
  function validationModels(){return validation?.models||[validation?.model].filter(Boolean);}
  function validationDataset(){return validation?.dataset||currentDataset()||null;}
  function validationContext(){if(!validation)return null;const set=validationDataset();return {schema:'constraint-validation-context/v2',model_id:validation.model.id,model_ids:validationModels().map(m=>m.id),model_pins:validationModels().map(m=>({model_id:m.id,catalog_version:m.catalog_version||m.model_version||null,catalog_sha256:m.content_sha256||m.provider_record_sha256||m.catalog_sha256||null})),source:validation.source,decision_id:validation.decisionId||null,decision_sha256:validation.decisionSha256||null,dataset_id:set?.id||null,dataset_version:set?.version||null,dataset_sha256:set?.content_sha256||null};}
  function showEvaluationStep(mode,{focus=false}={}){
    if(!evaluationPanels||!evaluationPanels[mode])return;
    evaluationMode=mode;
    for(const [key,panel]of Object.entries(evaluationPanels)){panel.hidden=key!==mode;evaluationButtons[key].setAttribute('aria-selected',String(key===mode));evaluationButtons[key].tabIndex=key===mode?0:-1;}
    if(focus)evaluationButtons[mode].focus();
  }
  function buildEvaluationNavigation(){
    const host=$('evaluations-view'),nav=node('div',undefined,'evaluation-step-nav');nav.id='evaluation-step-nav';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Evaluation workflow');
    evaluationPanels={};evaluationButtons={};
    for(const [key,label]of [['dataset','1 · Golden set'],['validate','2 · Validate selection'],['review','3 · Results & review']]){
      const panel=node('section');panel.id='evaluation-pane-'+key;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','evaluation-step-'+key);evaluationPanels[key]=panel;
      const control=button(label,()=>showEvaluationStep(key),'evaluation-step');control.id='evaluation-step-'+key;control.setAttribute('role','tab');control.setAttribute('aria-controls',panel.id);control.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const keys=Object.keys(evaluationPanels),at=keys.indexOf(key),next=keys[event.key==='Home'?0:event.key==='End'?keys.length-1:(at+(event.key==='ArrowRight'?1:-1)+keys.length)%keys.length];showEvaluationStep(next,{focus:true});};evaluationButtons[key]=control;nav.append(control);
    }
    host.querySelector('.lab-page-heading').after(nav);
    const context=node('p',undefined,'evaluation-context');context.id='evaluation-context';context.setAttribute('role','status');context.setAttribute('aria-live','polite');nav.after(context);
    const progress=$('bench-progress'),status=$('bench-status');if(progress)context.after(progress);if(status)(progress||context).after(status);
    evaluationPanels.dataset.append(host.querySelector('.lab-evaluation-grid'));
    evaluationPanels.validate.append(validationPanel);
    const empty=node('div',undefined,'evaluation-start');empty.id='evaluation-start';empty.append(node('strong','Start from a real candidate or shortlist.'),node('p','Choose a model in Select and click Validate. Its exact model identity and the same golden set stay attached through review.','lab-help'),button('Choose models in Select',()=>onNavigate('select'),'button secondary compact'));evaluationPanels.validate.prepend(empty);
    const results=host.querySelector('.lab-benchmark-output');results.hidden=!lastBenchmark;evaluationPanels.review.append(results);
    for(const element of [host.querySelector('.lab-run-history'),$('lab-evidence-panel'),$('lab-local-review')])if(element)evaluationPanels.review.append(element);
    for(const panel of Object.values(evaluationPanels))host.append(panel);
    const extra=node('details',undefined,'panel evaluation-extra-tools');extra.id='evaluation-extra-tools';extra.append(node('summary','Optional AI briefing and routing tools'));const extraBody=node('div');extraBody.id='evaluation-extra-tools-body';extraBody.append(host.querySelector('.lab-intelligence'));extra.append(extraBody);host.append(extra);
    showEvaluationStep('dataset');
  }
  function paintValidation(){
    const dataset=validationDataset(),models=validationModels(),count=dataset?.cases?.length||0,listed=models.map(m=>catalog.find(c=>c.id===m.id)),available=models.length>0&&listed.every(m=>m&&executable(m)&&!m.is_router&&m.id!=='openrouter/free');
    $('validation-model').textContent=models.length>1?`Validate ${models.length} fixed models on the same set`:models.length?`${models[0].name||models[0].id} · ${models[0].id}`:'Choose a model or shortlist in Select or a saved Decision, then validate those exact candidates here.';
    const modelList=$('validation-models');modelList.replaceChildren();if(models.length>1)for(const m of models){const row=node('div',undefined,'lab-validation-model');row.append(node('strong',m.name||m.id),node('code',m.id));if(m.catalog_version||m.content_sha256||m.provider_record_sha256)row.append(node('small',`Pin ${m.catalog_version||m.model_version||'version unknown'} · ${m.content_sha256||m.provider_record_sha256||'hash unknown'}`));modelList.append(row);}
    $('validation-dataset').textContent=dataset?`${dataset.name} · ${count} cases · version ${dataset.version||'unsaved'}${dataset.content_sha256?' · '+dataset.content_sha256:''}`:'Choose a saved evaluation set, or create one in the editor below.';
    $('validation-origin').textContent=validation?.decisionSha256?`Bound to decision SHA256 ${validation.decisionSha256}. New evidence does not rewrite the locked decision.`:validation?.source==='decision'?'Opened from a decision record. Save a new decision version after reviewing the results.':'Your next steps: choose the evaluation set, obtain real outputs, inspect grades, then apply evidence and capture a decision.';
    const calls=datasetCalls(dataset)*models.length;
    $('validation-plan').textContent=guestMode?guestLiveEnabled()?`Guest: paste/import actual outputs at no API cost. The optional trial runs only the first case for up to ${guestLimits().max_models} selected endpoints; it is never a full-set benchmark.`:'Paste or import actual outputs for every selected model without an account or API spend. Exact matching, human review, intervals and paired comparisons work locally.':available?`${calls} generation/judge calls · ${models.length} exact endpoint${models.length===1?'':'s'} × ${count} cases. ${calls>benchmarkLimit()?`Exceeds the ${benchmarkLimit()}-call limit; reduce the set or use actual imported outputs.`:'Listed generation price $0; judges, output caps, quotas and availability are checked before execution.'}`:'One or more exact endpoints are unavailable for hosted free inference. Paste actual outputs or import a harness run. No model will be silently substituted or dropped.';
    $('validation-live').textContent=models.length>1?'Run exact shortlist on this set':'Run exact model on this set';$('validation-live').hidden=guestMode;$('validation-live').disabled=!!activeJob||!dataset||!dataset.id||dataset.local||!available||calls>benchmarkLimit()||!research?.canWriteScope();
    $('validation-guest').hidden=!guestMode||!guestLiveEnabled();$('validation-guest').disabled=!!activeJob||!dataset||!available||models.length>guestLimits().max_models||dataset.cases[0].prompt.length>guestLimits().max_prompt_chars;
    $('validation-paste').disabled=!!activeJob||!models.length||!dataset;$('validation-use-selected').disabled=!!activeJob||!currentDataset();
    const setChoice=$('validation-set-select');setChoice.replaceChildren(new Option('Choose a saved golden set',''));
    const options=[...datasets];if(dataset&&!options.some(d=>d.id&&d.id===dataset.id))options.push({...dataset,id:dataset.id||'__draft'});
    for(const d of options)setChoice.append(new Option(`${d.name} · v${d.version||'draft'} · ${d.cases.length} cases${d.local?' · this browser':''}`,d.id||'__draft'));
    setChoice.value=dataset?.id||(dataset?'__draft':'');setChoice.disabled=!!activeJob||!options.length;
    const blockers=[];
    if(!models.length)blockers.push('Choose an exact model or shortlist in Select.');
    if(!dataset)blockers.push('Choose or save a golden set.');
    if(guestMode)blockers.push(guestLiveEnabled()?'Full-set live jobs require sign-in; the optional guest trial runs only one case.':'Hosted execution requires sign-in on this deployment. Supplied-output grading is available now.');
    else{if(!research?.canWriteScope())blockers.push('Select a workspace where you can create runs.');if(dataset?.local||dataset&&!dataset.id)blockers.push('Save this set to your authorized workspace before a hosted run.');if(!available&&models.length)blockers.push('Exact free endpoints are unavailable or not yet loaded. Import actual outputs; identities are not substituted.');if(calls>benchmarkLimit())blockers.push(`${calls} planned calls exceed the configured ${benchmarkLimit()}-call run cap.`);}
    $('validation-blockers').replaceChildren(...blockers.map(reason=>node('li',reason)));$('validation-blockers').hidden=!blockers.length;
    const context=$('evaluation-context');if(context)context.textContent=models.length?`${models.length} exact candidate${models.length===1?'':'s'} · ${dataset?dataset.name+' · '+count+' cases':'golden set not selected'} · ${guestMode?'local review available':'workspace execution'}`:'Choose a golden set, validate exact candidates, then review evidence.';
    if($('evaluation-start'))$('evaluation-start').hidden=!!models.length;

  }
  function startLocalValidation(){const dataset=validationDataset(),models=validationModels();if(!models.length||!dataset){showEvaluationStep('dataset');notify('bench-status','Choose the exact model shortlist and an evaluation set first.');$('eval-dataset').focus();return null;}showEvaluationStep('review');const staged=research.prepareSuppliedAnswers({models,dataset});notify('validation-status',`Enter actual outputs for ${models.length} model${models.length===1?'':'s'} on this exact set. Blank answers remain missing; attempted failures are recorded separately. No provider call or cloud upload occurs.`);return {status:'local_ready',mode:'local',model_id:models[0].id,model_ids:models.map(m=>m.id),dataset_id:dataset.id||null,focus_id:staged.focus_id};}
  async function prepareValidationModels({models,evidence=null,dataset=null,datasetId=null,source='select',decisionId=null,decisionSha256=null,start=false}={}){
    if(activeJob)return {status:'blocked',reason:'An operation is active',focus_id:activeJob.scope+'-progress'};
    if(!Array.isArray(models)||!models.length||models.length>6||models.some(m=>!m||typeof m.id!=='string'||!m.id.trim()||m.id.length>200)||new Set(models.map(m=>m.id)).size!==models.length)throw Error('Validation needs 1–6 distinct exact model IDs.');
    if(dataset&&(!Array.isArray(dataset.cases)||!dataset.cases.length||dataset.cases.length>500||dataset.cases.some(c=>typeof c.prompt!=='string'||typeof c.reference!=='string'||!c.prompt.trim()||!c.reference.trim())))throw Error('Supply 1–500 questions and reference answers for the validation set.');
    validation={model:structuredClone(models[0]),models:structuredClone(models),evidence,source,decisionId,decisionSha256,dataset:dataset?structuredClone(dataset):null};showEvaluationStep('validate');paintValidation();
    if(!validation.dataset){try{await refreshDatasets(false,datasetId);validation.dataset=currentDataset()||null;}catch{notify('validation-status','Saved sets could not be loaded. Your local output-review path remains available.');}if(!validation.dataset){try{validation.dataset=readDataset();}catch{}}}
    if(models.some(m=>!m.demo&&!catalog.some(c=>c.id===m.id))&&(!guestMode||guestLiveEnabled()))await refreshCatalog();
    const available=models.every(m=>!m.demo&&m.id!=='openrouter/free'&&!m.is_router&&catalog.some(c=>c.id===m.id&&executable(c)&&!c.is_router));
    if(available){selected=new Set(models.map(m=>m.id));paintCatalog();updateSelection();}
    if(validation.dataset?.cases.length<=MAX_EDITOR_CASES){$('eval-name').value=validation.dataset.name;fillCases(validation.dataset.cases);datasetEditingId=validation.dataset.id||null;}
    paintValidation();const data=validationDataset(),identity={model_id:models[0].id,model_ids:models.map(m=>m.id)};
    if(!data){showEvaluationStep('dataset');notify('validation-status','Exact model selection retained. Choose a saved golden set or enter your real questions and references below.');$('eval-name').focus();return {status:'needs_dataset',mode:'local',...identity,dataset_id:null,focus_id:'eval-name'};}
    if(guestMode||!available||!data.id||data.local)return startLocalValidation();
    $('eval-dataset').value=data.id;renderDatasetPreview();notify('validation-status','The exact shortlist and set are staged. Review its full call estimate before running or paste existing outputs.');$('validation-live').focus();
    if(start){const completed=await runBenchmark({validationOnly:true});return {status:completed?'completed':'blocked',mode:'hosted',...identity,dataset_id:data.id,focus_id:'lab-evidence-panel',job_id:lastHostedJobId};}
    return {status:'ready',mode:'hosted',...identity,dataset_id:data.id,focus_id:'validation-live'};
  }
  async function prepareValidation({model,...options}={}){return prepareValidationModels({...options,models:[model]});}
  async function prepareShortlistValidation({models,...options}={}){
    if(!Array.isArray(models)||models.length<2||models.length>6)throw Error('Choose 2–6 models for shortlist validation.');
    if(models.some(m=>m?.demo||String(m?.id||'').startsWith('demo/')||m?.is_router||['openrouter/free','openrouter/auto'].includes(m?.id)))throw Error('Use fixed real model IDs. Fictional candidates and changing routers cannot form a reproducible shortlist.');
    return prepareValidationModels({...options,models});
  }
  async function runValidationGuest(){
    const dataset=validationDataset(),models=validationModels();if(!dataset||!models.length||!guestLiveEnabled())return;
    if(models.length>guestLimits().max_models){notify('validation-status','The entire shortlist exceeds this host’s guest trial limit. Paste existing outputs; models were not silently dropped.','error');return;}
    const sample=dataset.cases[0];if(sample.prompt.length>guestLimits().max_prompt_chars){notify('validation-status','The first case is longer than the guest trial limit. Paste its existing output instead.','error');return;}
    await runGuestPrompt(models.map(m=>m.id),sample.prompt);if(!lastRun?.results?.length){notify('validation-status','No response was returned. Paste an existing answer or retry later.','error');return;}
    const observedAt=new Date().toISOString(),run=normalizeImportedRun({observed_at:observedAt,dataset:{name:dataset.name+' · first case only',cases:[sample]},responses:lastRun.results.map(r=>({...r,case_index:0,answer:typeof r.answer==='string'?r.answer:''}))});
    run.source='guest_live_single_case';run.parent_dataset_id=dataset.id||null;run.parent_dataset_sha256=dataset.content_sha256||null;run.validation_context=validationContext();run.subset_note=`First case only: 1 of ${dataset.cases.length} cases for ${models.length} model${models.length===1?'':'s'}. Do not treat this as validation of the full set.`;renderBenchmark(run);notify('validation-status',run.subset_note+' Inspect its exact grades or add human reviews.');
  }
  function paintMeasurementChoices(){const select=$('measure-model'),old=select.value;select.replaceChildren(new Option('Choose an exact free endpoint',''));for(const model of catalog.filter(m=>executable(m)&&m.id!=='openrouter/free'&&m.request_price_usd===0))select.append(new Option(model.name,model.id));if([...select.options].some(o=>o.value===old))select.value=old;else if(validation?.model&&[...select.options].some(o=>o.value===validation.model.id))select.value=validation.model.id;paintMeasurementPlan();}
  async function prepareMeasurement(model){
    if(!model||typeof model.id!=='string'||!model.id.trim())throw Error('Choose the exact model you want to measure.');
    onNavigate('playground');
    if(activeJob){notify('measure-status','Finish or stop the active operation before preparing a timing probe.');return {status:'blocked',model_id:model.id,focus_id:activeJob.scope+'-progress'};}
    if(!guestMode&&!catalog.some(m=>m.id===model.id))await refreshCatalog();
    paintMeasurementChoices();const available=[...$('measure-model').options].some(o=>o.value===model.id);
    $('measure-model').value=available?model.id:'';paintMeasurementPlan();
    const message=guestMode?'Import actual timing samples for '+model.id+' below. Repeated hosted probes require an account; no calls were started.':available?'Exact endpoint selected. Enter a representative prompt and review the bounded call estimate before running.':'This exact endpoint is not available for the hosted free probe. Import its actual timing samples below; no model was substituted.';
    notify('measure-status',message);$('lab-measurement').scrollIntoView({behavior:'smooth',block:'start'});const focus=available&&!guestMode?'measure-prompt':'measure-import';$(focus).focus();
    return {status:available&&!guestMode?'ready':'import_ready',model_id:model.id,focus_id:focus};
  }
  function paintMeasurementPlan(){const count=Number($('measure-samples').value);$('measure-plan').textContent=guestMode?'Guests can import their own observed timing samples below. A repeated live probe needs sign-in; a three-call guest allowance cannot establish production P95.':`${count} explicitly requested free-endpoint calls · at most ${count*Number($('measure-max-tokens').value)} output tokens · shared account/workspace daily caps apply. No retries, no paid fallback, no judges.`;$('measure-run').disabled=guestMode||!!activeJob||!$('measure-model').value;}
  async function runMeasurement(){
    const payload={model_id:$('measure-model').value,prompt:$('measure-prompt').value.trim(),samples:$('measure-samples').valueAsNumber,concurrency:Number($('measure-concurrency').value),target_qps:$('measure-qps').valueAsNumber,max_tokens:$('measure-max-tokens').valueAsNumber};
    if(!payload.prompt){notify('measure-status','Enter the actual representative prompt to time.','error');$('measure-prompt').focus();return;}
    await runJob('measurement',payload,'measure',job=>{$('measure-status').textContent=`${job.completed_calls||0} of ${job.total_calls||payload.samples} timing samples returned. Data remains scoped to this exact probe.`;},(data,job)=>{if(data.schema==='constraint-latency-probe/v1')renderMeasurement({...data,id:job.id});},'/measurements/latency');
  }
  function renderMeasurement(data,imported=false){
    if(data?.schema!=='constraint-latency-probe/v1'||typeof data.model_id!=='string'||!data.model_id.trim()||!Array.isArray(data.response_samples)||!data.response_samples.length||data.response_samples.length>2000)throw Error('Use a constraint-latency-probe/v1 record with an exact model ID and 1–2000 actual response_samples.');
    const allowed=['schema','model_id','id','observed_at','started_at','finished_at','requested_samples','attempted_calls','successful_samples','failed_samples','not_attempted_samples','response_samples','scope','empirical_quantiles','tokens','load','observed_providers','unknown_provider_samples','known_cost_usd','unknown_cost_calls','effective_models','run_status','source','limitations'];lastProbe=Object.fromEntries(allowed.filter(k=>data[k]!==undefined).map(k=>[k,data[k]]));
    // Imported probe exports retain only documented primitives; no opaque request/config objects.
    const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>value?.[k]===null||['string','boolean','number'].includes(typeof value?.[k])).map(k=>[k,typeof value[k]==='string'?value[k].slice(0,600):value[k]]));
    lastProbe.response_samples=data.response_samples.map((r,i)=>{if(!r||typeof r.success!=='boolean'||r.success&&(!finite(r.latency_seconds)||r.latency_seconds<=0))throw Error(`Sample ${i+1} needs an explicit success flag and a positive measured duration on success.`);return pick(r,['index','requested_model','effective_model','provider','system_fingerprint','started_at','finished_at','success','attempted','latency_seconds','provider_wall_seconds','input_tokens','output_tokens','cost','concurrency','concurrency_cap','target_qps','truncated','error_code']);});
    lastProbe.scope=pick(data.scope,['prompt_sha256','prompt_characters','same_prompt_repeated','max_output_tokens','target_qps','concurrency_cap','sampling_note','network_included','local_client_wait_included','temperature']);
    lastProbe.load=pick(data.load,['duration_seconds','target_qps','observed_attempts_per_second','concurrency_cap','max_observed_concurrency']);
    lastProbe.empirical_quantiles=pick(data.empirical_quantiles,['mean_seconds','p50_seconds','p95_seconds','n','method']);
    lastProbe.tokens=Object.fromEntries(['input','output'].map(k=>[k,pick(data.tokens?.[k],['n','mean','p50','p95','min','max'])]));
    lastProbe.limitations=Array.isArray(data.limitations)?data.limitations.filter(s=>typeof s==='string').slice(0,20).map(s=>s.slice(0,600)):[];
    lastProbe.observed_providers=[...new Set(lastProbe.response_samples.filter(s=>s.success&&typeof s.provider==='string'&&s.provider).map(s=>s.provider))];lastProbe.unknown_provider_samples=lastProbe.response_samples.filter(s=>s.success&&!s.provider).length;
    lastProbe.effective_models=Array.isArray(data.effective_models)?data.effective_models.filter(s=>typeof s==='string').slice(0,30).map(s=>s.slice(0,200)):[];
    for(const k of allowed)if(!['response_samples','scope','empirical_quantiles','tokens','load','observed_providers','limitations','effective_models'].includes(k)&&lastProbe[k]!==undefined&&lastProbe[k]!==null&&!['string','number','boolean'].includes(typeof lastProbe[k]))delete lastProbe[k];
    if(imported)lastProbe.source='Imported user-supplied timing profile (unverified): '+String(data.source||'source not supplied').slice(0,300);
    data=lastProbe;const host=$('measure-results');host.replaceChildren();const good=data.response_samples.filter(r=>r.success===true&&finite(r.latency_seconds)&&r.latency_seconds>0),sorted=good.map(r=>r.latency_seconds).sort((a,b)=>a-b),q=p=>{if(!sorted.length)return null;return sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];};
    host.append(node('h3','Observed end-to-end profile · '+data.model_id),node('p',`${good.length}/${data.response_samples.length} successful recorded responses · empirical P50 ${seconds(q(.5))} · empirical P95 ${seconds(q(.95))}`),node('p',`Observed ${data.observed_at||'timestamp missing'} · target ${number(data.load?.target_qps)} QPS · actual ${number(data.load?.observed_attempts_per_second)} attempts/s · observed concurrency ${number(data.load?.max_observed_concurrency)}`,'lab-help'),node('p','Small-sample nearest-rank quantiles, not a production P95 guarantee. Failed calls remain in the sample list and are excluded from success-only quantiles. Total duration is never converted to decode speed.','lab-result-notice'));
    host.append(node('p',`Observed providers: ${data.observed_providers.join(', ')||'none reported'} · ${data.unknown_provider_samples} successful samples have no reported provider. A model author is not a serving-provider identity.`,'lab-help'));
    const details=node('details',undefined,'lab-measurement-detail');details.append(node('summary','Inspect every observed timing sample'));data.response_samples.forEach((r,i)=>details.append(node('p',`${i+1}. ${r.success?'Completed':'Failed / not attempted'} · ${seconds(r.latency_seconds)} · input ${number(r.input_tokens)} / output ${number(r.output_tokens)} · ${r.effective_model||r.requested_model||data.model_id} · provider ${r.provider||'unknown'}${r.error_code?' · '+r.error_code:''}`)));host.append(details);
    const output=good.map(r=>r.output_tokens).filter(finite),input=good.map(r=>r.input_tokens).filter(finite).sort((a,b)=>a-b),iq=p=>{if(!input.length)return null;return input[Math.max(0,Math.ceil(input.length*p)-1)];};
    $('measure-scope').value=JSON.stringify({avgResponseTokens:output.length?Math.max(1,Math.round(output.reduce((n,v)=>n+v,0)/output.length)):null,promptP50Tokens:iq(.5),promptP95Tokens:iq(.95),peakQps:data.load?.target_qps??data.scope?.target_qps??0,concurrentUsers:data.load?.concurrency_cap??data.scope?.concurrency_cap??0},null,2);$('measure-scope-accept').checked=false;$('measure-evidence-controls').hidden=false;$('measure-export').disabled=false;
  }

  async function prepareBenchmark(model,{datasetId,autoRun=false}={}) {
    if(activeJob){toast('Finish or stop the active run before preparing another benchmark.');return false;}
    if(!model || model.demo || String(model.id).startsWith('demo/')){showEvaluationStep('review');notify('bench-status','Fictional candidates cannot run a live benchmark. Use the local scoring exercise below, or import a real endpoint.');research?.showLocal();return false;}
    if(!catalog.some(m=>m.id===model.id))await refreshCatalog();
    const candidate=catalog.find(m=>m.id===model.id);
    if(!candidate||!executable(candidate)){showEvaluationStep('review');notify('bench-status','This exact endpoint is not a currently listed free text endpoint. No model was substituted. Import its actual outputs in local review, or use an external harness.','error');research?.showLocal();return false;}
    selected=new Set([model.id]);paintCatalog();updateSelection();
    try{await refreshDatasets(false,datasetId);}catch{}
    const selectedDataset=currentDataset();
    if(selectedDataset){$('eval-name').value=selectedDataset.name;fillCases(selectedDataset.cases);datasetEditingId=selectedDataset.id;}
    notify('bench-status',`${nameFor(model.id)} is selected for validation. ${guestMode?'Hosted calls require sign-in. You can grade its existing outputs locally now.':selectedDataset?'Review the dataset and call estimate, then run the benchmark.':'Create or select your golden set, then run the benchmark.'}`);
    showEvaluationStep('dataset');$('eval-dataset').focus();if(autoRun&&!guestMode&&selectedDataset)await runBenchmark();return true;
  }

  function evidence() {
    const value = getEvidence();
    if (!value || !Array.isArray(value.candidates) || !value.candidates.length) throw Error('Add at least one model with complete cost, quality, latency, context and weights information in Select.');
    if (![value.budget, value.max_latency].every(value => finite(value) && value > 0)) throw Error('Enter positive budget and latency limits in Select.');
    return value;
  }
  function buildShortlist(value) {
    const weights = value.weights || { quality: .4, cost: .3, latency: .3 };
    const rows = value.candidates.map(candidate => {
      const reasons = [];
      if (candidate.cost > value.budget) reasons.push(`Over budget by ${money(candidate.cost - value.budget)}.`);
      if (candidate.quality < value.min_quality) reasons.push(`${number(value.min_quality - candidate.quality)} quality points below your minimum.`);
      if (candidate.latency > value.max_latency) reasons.push(`${seconds(candidate.latency - value.max_latency)} over the response limit.`);
      if (candidate.context < value.required_context) reasons.push(`Needs ${number(value.required_context - candidate.context)} more context tokens.`);
      if (value.requires_open_weights && !candidate.open_weights) reasons.push('Does not meet your open-weights requirement.');
      const qualified = !reasons.length, score = qualified ? candidate.quality / 100 * weights.quality + (1 - candidate.cost / value.budget) * weights.cost + (1 - candidate.latency / value.max_latency) * weights.latency : null;
      return { ...candidate, qualified, reasons: reasons.length ? reasons : ['Meets all configured limits.'], weighted_score: score };
    });
    const recommended = rows.filter(row => row.qualified).sort((a, b) => b.weighted_score - a.weighted_score);
    return { recommended, rejected: rows.filter(row => !row.qualified), winner: recommended[0] || null, includes_demo: rows.some(row => row.demo) };
  }
  function renderShortlist(data) {
    lastDecision = data; const host = $('decision-results'); host.replaceChildren();
    const intro = node('div', undefined, 'lab-decision-intro'); intro.append(node('span', 'CALCULATED SHORTLIST', 'eyebrow'), node('h3', data.winner ? `${data.winner.name || data.winner.id} fits your constraints.` : 'No model meets every constraint.'));
    intro.append(node('p', data.includes_demo ? 'Includes fictional demo models with invented prices and metrics. Remove the demos to make a real decision.' : 'Uses your supplied model estimates. Validate the shortlist with your own benchmark.')); host.append(intro);
    const grid = node('div', undefined, 'lab-shortlist-grid');
    for (const row of [...(data.recommended || []), ...(data.rejected || [])]) {
      const card = node('article', undefined, 'lab-shortlist-row'), heading = node('div', undefined, 'lab-section-heading'); heading.append(node('h4', (row.name || row.id) + (row.demo ? ' (demo)' : '')), node('span', row.qualified ? 'Within limits' : 'Outside limits', 'lab-result-tag ' + (row.qualified ? 'good' : 'error'))); card.append(heading);
      card.append(node('p', `${money(row.cost)} / month · Quality ${number(row.quality)} · ${seconds(row.latency)}`));
      const reasons = node('ul'); (row.reasons || []).forEach(reason => reasons.append(node('li', typeof reason === 'string' ? reason : reason.message || 'Constraint not met.'))); card.append(reasons); grid.append(card);
    }
    host.append(grid);
    if (data.ai_brief) { const brief = node('div', undefined, 'lab-ai-brief'); brief.append(node('h3', 'AI interpretation'), renderAnswer(data.ai_brief.text), node('small', 'Generated by ' + data.ai_brief.model + ' · ' + money(data.ai_brief.cost))); host.append(brief); }
    if (data.ai_brief_error) appendBriefError(data.ai_brief_error_details || data.ai_brief_error);
  }
  function appendBriefError(error) {
    const details = errorDetails(error), section = node('div', undefined, 'lab-ai-brief'); section.append(node('h3', 'AI interpretation unavailable'), node('p', details.message), node('p', details.hint || 'Your calculated shortlist above remains valid.')); $('decision-results').append(section);
  }
  function simulateRouting(value, share) {
    const pairs = [];
    for (const easy of value.candidates) for (const hard of value.candidates) {
      if (easy.id === hard.id || easy.cost > hard.cost) continue;
      const active = [...(share > 0 ? [easy] : []), ...(share < 1 ? [hard] : [])], cost = share * easy.cost + (1 - share) * hard.cost;
      const reasons = [];
      if (cost > value.budget) reasons.push('Combined estimate exceeds the budget.');
      if (active.some(model => model.quality < value.min_quality)) reasons.push('An active branch is below the quality minimum.');
      if (active.some(model => model.latency > value.max_latency)) reasons.push('An active branch exceeds the response limit.');
      if (active.some(model => model.context < value.required_context)) reasons.push('An active branch has insufficient context.');
      if (value.requires_open_weights && active.some(model => !model.open_weights)) reasons.push('An active branch does not have open weights.');
      pairs.push({ easy, hard, cost, reasons, qualified: !reasons.length, quality: share * easy.quality + (1 - share) * hard.quality, latency: Math.max(...active.map(model => model.latency)) });
    }
    return pairs.sort((a, b) => Number(b.qualified) - Number(a.qualified) || a.cost - b.cost);
  }
  function renderRoutes(value) {
    const share = Number($('decision-share').value) / 100, rows = simulateRouting(value, share), host = $('decision-results'); host.replaceChildren();
    const intro = node('div', undefined, 'lab-decision-intro'); intro.append(node('h3', 'A workload split, simulated.'), node('p', 'No live traffic is routed. Both branches assume the same token mix; classifier overhead is excluded. Hard limits apply to every active branch. Routed quality is unknown until the policy is tested on labeled tasks.')); host.append(intro);
    if (!rows.length) { host.append(node('p', 'Add two distinct complete candidates to explore a routing pair.', 'lab-empty compact')); return; }
    const grid = node('div', undefined, 'lab-shortlist-grid');
    rows.slice(0, 8).forEach(row => { const card = node('article', undefined, 'lab-shortlist-row'); card.append(node('span', row.qualified ? 'Passes simulated limits' : 'Outside simulated limits', 'lab-result-tag ' + (row.qualified ? 'good' : 'error')), node('h4', `${row.easy.name || row.easy.id}${row.easy.demo ? ' (demo)' : ''} → ${row.hard.name || row.hard.id}${row.hard.demo ? ' (demo)' : ''}`), node('p', `${Math.round(share * 100)}% easy / ${Math.round((1 - share) * 100)}% hard workload`)); const metrics = node('div', undefined, 'lab-response-metrics'); metrics.append(metric('Monthly estimate', money(row.cost)), metric('Routed quality', 'Not measured'), metric('Worst response', seconds(row.latency))); card.append(metrics); if (row.reasons.length) card.append(node('p', row.reasons.join(' '))); grid.append(card); }); host.append(grid);
  }
  async function decide(mode) {
    if (activeJob) return;
    try {
      const value = evidence();
      if (mode === 'routing') { renderRoutes(value); notify('decision-status', 'Routing simulation ready. No model calls made.', 'success'); return; }
      const local = buildShortlist(value); renderShortlist(local); notify('decision-status', 'Shortlist calculated locally. No model calls made.', 'success');
      if (mode === 'ai') await runJob('recommend', { ...value, use_ai: true }, 'decision', null, data => { if (data.recommended) renderShortlist(data); else if (data.error) appendBriefError(data.error); });
    } catch (error) { showError('decision-status', error); }
  }
  function updateEvidenceCaption() {
    try { const value = getEvidence(); const count = value?.candidates?.length || 0; $('decision-evidence-caption').textContent = `${count} complete calculator ${count === 1 ? 'candidate' : 'candidates'} available${value?.candidates?.some(row => row.demo) ? ' · Includes illustrative data' : ''}. Decision briefs require known prices, quality, timing, context and open-weights status.`; }
    catch { $('decision-evidence-caption').textContent = 'Complete the calculator inputs to prepare evidence.'; }
  }

  const examples = { reasoning: 'A bat and ball cost $1.10 together. The bat costs $1 more than the ball. What does the ball cost? Explain briefly.', code: 'Write a Python function that returns duplicate values from a list in O(n) expected time. Include a small example and explain space complexity.', instructions: 'Explain how DNS works in exactly three sentences, using everyday language. Do not use technical abbreviations.' };
  $('lab-check').onclick = checkConnection; $('lab-load').onclick = refreshCatalog; $('lab-search').oninput = paintCatalog;
  $('lab-clear-selection').onclick = () => { selected.clear(); paintCatalog(); updateSelection(); };
  $('lab-import-selection').onclick = importSelection; $('eval-use-comparison').onclick = importSelection;
  $('lab-prompt').oninput = () => { $('lab-prompt-count').textContent = `${$('lab-prompt').value.length.toLocaleString()} / ${(guestLiveEnabled()?guestLimits().max_prompt_chars:4000).toLocaleString()}`; updateSelection(); }; $('lab-max-tokens').onchange=updateSelection;
  document.querySelectorAll('[data-lab-example]').forEach(control => control.onclick = () => { if (activeJob) return; $('lab-prompt').value = examples[control.dataset.labExample]; $('lab-prompt').dispatchEvent(new Event('input')); $('lab-prompt').focus(); });
  $('lab-run').onclick = () => runPrompt(false); $('lab-evaluate').onclick = () => runPrompt(true);
  $('lab-export').onclick = () => lastRun && downloadJSON('constraint-playground-results.json', { ...lastRun, exported_at: new Date().toISOString() });
  for (const scope of ['lab', 'bench', 'decision','measure']) {
    $(scope + '-cancel').onclick = cancelJob;
    $(scope + '-resume').onclick = async () => { if (activeJob?.scope !== scope || !activeJob.id) return; const current = activeJob; try { await monitorJob(current, await api('/jobs/' + encodeURIComponent(current.id), undefined, { base: current.base })); } catch (error) { showError(scope + '-status', error); } };
  }
  $('eval-add-case').onclick = () => addCase(); $('eval-import').onclick = importJSON;
  $('eval-example').onclick = () => { datasetEditingId=null; $('eval-name').value = 'Networking basics'; fillCases([{ prompt: 'What is DNS?', reference: 'DNS resolves domain names to IP addresses.' }, { prompt: 'Compare TCP and UDP in two sentences.', reference: 'TCP provides reliable, ordered delivery with retransmission. UDP sends datagrams without guaranteeing delivery or order.' }]); notify('eval-status', guestMode?'Example loaded. Save a version in this browser or paste supplied answers for local review.':'Example loaded. Review it, then save a private version.'); };
  $('eval-edit-selected').onclick = async () => { const saved = currentDataset(); if (!saved) return; try { const data = saved.local?saved:await api('/datasets/' + encodeURIComponent(saved.id)); datasetEditingId=data.id;$('eval-name').value = data.name; fillCases(data.cases); notify('eval-status', 'Loaded into the editor. Saving creates a child version and keeps the original unchanged.'); } catch (error) { showError('eval-status', error); } };
  $('eval-save').onclick = saveDataset; $('eval-refresh').onclick = () => refreshDatasets().catch(() => {}); $('eval-dataset').onchange = renderDatasetPreview;
  $('eval-download').onclick = () => { try { downloadJSON('constraint-golden-set.json', readDataset()); } catch (error) { showError('eval-status', error); } };
  $('eval-download').after(button('Export harness JSONL',()=>{try{const data=readDataset();const blob=new Blob([data.cases.map(c=>JSON.stringify({input:c.prompt,expected_output:c.reference,grading:c.grading})).join('\n')+'\n'],{type:'application/x-ndjson'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='constraint-eval.jsonl';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){showError('eval-status',e);}},'button secondary compact'));
  $('eval-run').onclick = runBenchmark; $('bench-export').onclick = () => lastBenchmark && downloadJSON('constraint-benchmark-results.json', lastBenchmark);
  $('decision-local').onclick = () => decide('local'); $('decision-ai').onclick = () => decide('ai'); $('decision-route').onclick = () => decide('routing');
  $('decision-share').oninput = () => { const percent = $('decision-share').value + '%'; $('decision-share-value').textContent = percent; $('decision-share').style.setProperty('--range-progress', percent); };
  $('decision-share').style.setProperty('--range-progress', '70%');
  window.addEventListener('constraint:statechange', updateEvidenceCaption);
  const initialResults = node('div',undefined,'lab-empty lab-start-state'); initialResults.append(node('strong','Your first experiment'),node('p','1. Choose a real model. 2. Write a prompt or load an example. 3. Run it to compare answers, measured response time and reported cost.'));
  initialResults.append(button('Try an example prompt',()=>{$('lab-prompt').value=examples.code;$('lab-prompt').dispatchEvent(new Event('input'));$('lab-prompt').focus();},'button secondary compact'));
  if(guestMode){const signIn=node('a','Sign in for private history and judged runs','guest-lab-link');signIn.href='/signin';initialResults.append(signIn);}
  $('lab-results').append(initialResults);
  $('bench-results').append(node('div', 'Your benchmark evidence will appear here after the first run.', 'lab-empty compact'));
  if (guestMode) {
    for (const id of ['lab-notice','eval-plan','decision-evidence-caption']) {
      const el=$(id);const link=node('a','Sign in for hosted inference and private cloud saves','guest-lab-link');link.href='/signin';el.after(link);
    }
    $('eval-dataset').replaceChildren(new Option('Save your first local dataset',''));
    $('eval-dataset').disabled=true;
  }
  for(const [id,copy] of [['lab-notice','Privacy: live prompts and generated answers go to OpenRouter and its upstream providers. Do not send passwords, secrets, personal or confidential data.'],['eval-plan','Privacy: questions, references and answers used in hosted evaluation are sent to providers. Saved datasets and benchmark results may be stored in your account. Local drafts and supplied-answer reviews stay in this browser; a click to save privately uploads them to your server.']]) {const el=node('p',copy,'lab-help research-privacy');$(id).after(el);}
  if(guestMode){const boundary=node('p','Guest mode: local calculations, model discovery and supplied-answer review work without sign-in. Checking whether this host enables a bounded live trial…','lab-notice');boundary.id='guest-mode-boundary';$('lab-notice').before(boundary);}
  research=initResearchLab({api,guestMode,getDataset:researchDataset,getCatalog:()=>catalog,getSelected:()=>[...selected],onImportedRun:renderBenchmark,onChange:updateSelection,onToast:toast,onApplyEvidence:(row,data)=>onBenchmarkEvidence(row,data),onNavigate});
  buildEvaluationNavigation();
  if(guestMode){$('eval-save').after(button('Clear local datasets',()=>{if(!confirm('Delete the local dataset versions saved by this app in this browser? Export first if needed.'))return;localStorage.removeItem(localDatasetKey);datasetEditingId=null;refreshDatasets(false);},'lab-text-button'));}

  $('validation-new-set').onclick=()=>{showEvaluationStep('dataset');$('eval-name').focus();};
  $('validation-refresh-sets').onclick=()=>refreshDatasets(false).catch(error=>showError('validation-status',error));
  $('validation-set-select').onchange=()=>{const chosen=datasets.find(d=>d.id===$('validation-set-select').value);if(!chosen||!validation)return;validation.dataset=structuredClone(chosen);$('eval-dataset').value=chosen.id;renderDatasetPreview();paintValidation();notify('validation-status','The selected set version is now bound to every exact candidate. No run started.');};
  $('validation-use-selected').onclick=()=>{if(!validation){const model=catalog.find(m=>selected.has(m.id));if(model)validation={model,source:'playground'};}if(validation)validation.dataset=currentDataset()||null;paintValidation();};
  $('validation-paste').onclick=startLocalValidation;$('validation-import').onclick=()=>{showEvaluationStep('review');$('lab-local-review').scrollIntoView({behavior:'auto',block:'start'});$('review-import').focus();};$('validation-live').onclick=()=>runBenchmark({validationOnly:true});$('validation-guest').onclick=runValidationGuest;
  $('measure-run').onclick=runMeasurement;$('measure-model').onchange=paintMeasurementPlan;for(const id of ['measure-samples','measure-concurrency','measure-qps','measure-max-tokens'])$(id).oninput=paintMeasurementPlan;
  $('measure-import').onclick=()=>$('measure-import-file').click();$('measure-import-file').onchange=async()=>{const file=$('measure-import-file').files?.[0];if(!file)return;try{if(file.size>2*1024*1024)throw Error('Use at most 2 MB of observed timing samples.');renderMeasurement(JSON.parse(await file.text()),true);notify('measure-status','Imported user-supplied timing evidence. Source claims are not independently verified.');}catch(error){showError('measure-status',error);}finally{$('measure-import-file').value='';}};
  $('measure-export').onclick=()=>lastProbe&&downloadJSON('constraint-latency-probe.json',lastProbe);
  $('measure-apply').onclick=()=>{try{if(!$('measure-scope-accept').checked)throw Error('Review and accept the exact workload scope first.');const profile=latencyProfileFromProbe(lastProbe,{acceptedScope:JSON.parse($('measure-scope').value)});onLatencyEvidence(lastProbe.model_id,profile,lastProbe);notify('measure-status','Timing profile prepared for an explicit evidence review in Select. No traffic was switched.');}catch(error){showError('measure-status',error);}};

  addCase(); paintCatalog(); updateSelection(); updateEvidenceCaption(); checkConnection();
  return {
    refreshCatalog, enterPlayground, openWithModel, prepareBenchmark, prepareValidation, prepareShortlistValidation, prepareMeasurement, showEvaluationStep, useComparisonSelection: importSelection,
    hasActiveJob: () => Boolean(activeJob),
    connectionChanged: (autoLoad = false) => { if (activeJob) { toast('Stop the active run before changing the backend connection.'); return; } ++catalogEpoch; catalogRequest=null; catalogBusy=false; catalogAttempted=false; catalogLoaded=false; catalogFailed=false; catalog = []; selected.clear(); datasets = []; onCatalog([]); $('lab-catalog-meta').textContent = 'No catalog loaded'; $('lab-load').disabled=false; $('lab-load').textContent='Load free model catalog ↗'; $('lab-load').classList.add('primary'); $('lab-load').classList.remove('secondary'); paintCatalog(); updateSelection(); checkConnection(); if(autoLoad)enterPlayground(); },
    getSelectedModels: () => catalog.filter(model => selected.has(model.id)),
    getCatalog: () => [...catalog]
  };
}

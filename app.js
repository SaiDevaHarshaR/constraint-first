import { runCalculator, validateModel, DEFAULT_WEIGHTS } from './engine/index.js';
import { SAMPLE_MODELS, DEFAULT_CONSTRAINTS, DEFAULT_WORKLOAD } from './data/models.js';
import { PRIORITY_KEYS, normalizePriorities, isModifiedDemo, relaxationOptions } from './engine/ui-state.js?v=11.6';
import { TradeoffChart, constraintIssues } from './charts.js?v=11.6';
import { mountOnboarding } from './assets/onboarding.js?v=11.6';
import { initLab } from './lab.js?v=11.6';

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
const MODEL_FIELDS = { input_price_per_million: 'input price', output_price_per_million: 'output price', quality_score: 'quality score', ttft_ms: 'first-token time', output_tokens_per_second: 'generation speed', context_window: 'context capacity', open_weights: 'open-weights status', monthlyCost: 'monthly cost', estimatedLatency: 'response time' };
const VIEWS = { select: ['Model selection', 'Choose AI models that fit your workload.'], compare: ['Compare models', 'Evidence, side by side.'], playground: ['Model playground', 'One task. Real responses.'], evaluations: ['Evaluations', 'Build evidence for your workload.'] };
const guestMode = document.querySelector('meta[name="workspace-mode"]')?.content === 'guest';
const accountId = document.querySelector('meta[name="workspace-id"]')?.content || '';
const STORAGE = accountId ? 'constraint.account.'+accountId : 'constraint.workspace.v9';
const saved = readStorage(STORAGE);
let models = Array.isArray(saved?.models) && saved.models.length <= 100 && saved.models.every(m => !validateModel(m, { allowUnknown: true }).length) && new Set(saved.models.map(m => m.id)).size === saved.models.length ? saved.models : structuredClone(SAMPLE_MODELS);
let comparison = new Set(Array.isArray(saved?.comparison) ? saved.comparison.filter(id => models.some(m => m.id === id)).slice(0, 6) : models.slice(0, 2).map(m => m.id));
let selectedId = models.some(m => m.id === saved?.selectedId) ? saved.selectedId : null;
let constraints = { ...DEFAULT_CONSTRAINTS }, workload = { ...DEFAULT_WORKLOAD }, weights = DEFAULT_WEIGHTS;
let analysis = null, currentView = 'select', chartMode = 'cost-quality', catalog = [], catalogFilter = 'workspace', toastTimer, lab;
let apiBase = location.port === '5500' || !location.origin || location.origin === 'null' ? (readTextStorage('constraint.api.v9') || 'http://localhost:8000') : location.origin;
let restoring = false, inspectionActive = false, lastInputSignature = null;
const SUPPORT_WORKLOAD = {inputTokens:15000000,outputTokens:5000000,avgResponseTokens:100};
let exampleApplied = saved?.exampleApplied === true || saved?.scenario === "support50k";
let exampleExpanded = !exampleApplied;

function readStorage(key) { try { return JSON.parse((accountId && key===STORAGE ? sessionStorage : localStorage).getItem(key)); } catch { return null; } }
function readTextStorage(key) { try { return localStorage.getItem(key); } catch { return null; } }
function storeText(key, value) { try { (accountId && key===STORAGE ? sessionStorage : localStorage).setItem(key, value); return true; } catch { return false; } }
function saveWorkspace() { storeText(STORAGE, JSON.stringify({ models, comparison: [...comparison], selectedId, constraints, workload, priority: $('ranking-mode').value, priorityValues: readPriorityValues(), scenario: $('scenario').value, exampleApplied })); }
function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5200); }
function announceChange() { window.dispatchEvent(new CustomEvent('constraint:statechange', { detail: { valid: analysis?.success === true, models: models.length } })); }

function navigate(view, focus = false) {
  if (!VIEWS[view]) view = 'select';
  currentView = view;
  document.querySelectorAll('.view').forEach(element => { element.hidden = element.id !== view + '-view'; element.classList.toggle('active-view', !element.hidden); });
  document.querySelectorAll('[data-view]').forEach(control => { const active = control.dataset.view === view; control.classList.toggle('active', active); if (active) control.setAttribute('aria-current', 'page'); else control.removeAttribute('aria-current'); });
  $('page-title').textContent = VIEWS[view][0]; $('page-subtitle').textContent = VIEWS[view][1];
  $('scenario-control').hidden = view === 'playground' || view === 'evaluations';
  $('export-open').hidden = view === 'playground' || view === 'evaluations';
  $('data-notice').hidden = view === 'playground';
  document.title = 'Constraint — ' + VIEWS[view][0];
  try { history.replaceState(null, '', '#' + view); } catch { /* File previews may have restricted history. */ }
  if (view === 'select') chart.update({ mode: chartMode });
  if (view === 'compare') renderCompare();
  if (view === 'playground') lab?.enterPlayground?.();
  if (focus) { $('page-title').tabIndex = -1; $('page-title').focus({ preventScroll: true }); }
}
document.querySelectorAll('[data-view]').forEach(control => control.addEventListener('click', () => navigate(control.dataset.view)));
window.addEventListener('hashchange', () => navigate(location.hash.slice(1)));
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
$('settings-form').addEventListener('submit', event => { event.preventDefault(); if (lab?.hasActiveJob()) { toast('Stop the active model run before changing the API address.'); return; } try { const url = new URL($('api-base').value.trim()); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error(); apiBase = url.href.replace(/\/$/, ''); storeText('constraint.api.v9', apiBase); $('settings-dialog').close(); lab?.connectionChanged(currentView === 'playground'); toast('API address saved. Checking the connection…'); } catch { $('api-base').setCustomValidity('Enter an HTTP or HTTPS address without credentials, query parameters or fragments.'); $('api-base').reportValidity(); } });
$('api-base').addEventListener('input', () => $('api-base').setCustomValidity(''));
for (const id of ['methodology-open', 'chart-info']) $(id).onclick = () => openDialog('methodology-dialog');
$('export-open').onclick = () => { if (!analysis?.success) return toast('Correct the calculator inputs before exporting.'); openDialog('export-dialog'); };

function readPriorityValues() { return Object.fromEntries(PRIORITY_KEYS.map(key => [key, $('weight-' + key).valueAsNumber])); }
function writePriorityValues(values) { for (const key of PRIORITY_KEYS) $('weight-' + key).value = values[key]; }
function setPriorityPreset(preset) { writePriorityValues(Object.fromEntries(PRIORITY_KEYS.map(key => [key, Math.round((WEIGHTS[preset] || DEFAULT_WEIGHTS)[key] * 100)]))); }
function readInputs() {
  constraints = { budget: $('budget').valueAsNumber, minQuality: $('quality').valueAsNumber, maxLatency: $('maxLatency').valueAsNumber, requiredContext: $('requiredContext').valueAsNumber, requiresOpenWeights: $('requireOpenWeights').checked };
  workload = { inputTokens: $('inputTokens').valueAsNumber, outputTokens: $('outputTokens').valueAsNumber, avgResponseTokens: $('avgRespTokens').valueAsNumber };
  weights = normalizePriorities(readPriorityValues());
  for (const key of PRIORITY_KEYS) { const percent = number(weights[key] * 100) + '%'; $('weight-' + key + '-value').textContent = percent; $('summary-weight-' + key).textContent = percent; $('summary-bar-' + key).style.setProperty('--weight', (weights[key] * 100) + '%'); $('weight-' + key).style.setProperty('--range-progress', $('weight-' + key).value + '%'); }
  $('mobile-constraint-summary').textContent = `${money(constraints.budget)} / mo · Q ≥ ${number(constraints.minQuality)} · ≤ ${seconds(constraints.maxLatency)}`;
  $('quality-value').replaceChildren(document.createTextNode(number(constraints.minQuality) + ' '), node('span', '/ 100'));
  $('quality').style.setProperty('--range-progress', constraints.minQuality + '%');
  $('workload-summary').textContent = compact(workload.inputTokens) + ' input · ' + compact(workload.outputTokens) + ' output';
}
function writeInputs(c, w) {
  restoring = true; inspectionActive = false;
  for (const [id, key] of Object.entries({ budget: 'budget', quality: 'minQuality', maxLatency: 'maxLatency', requiredContext: 'requiredContext' })) $(id).value = c[key];
  $('requireOpenWeights').checked = c.requiresOpenWeights;
  for (const [id, key] of Object.entries({ inputTokens: 'inputTokens', outputTokens: 'outputTokens', avgRespTokens: 'avgResponseTokens' })) $(id).value = w[key];
  restoring = false;
}
if (saved?.constraints && saved?.workload && runCalculator([], saved.constraints, saved.workload).success) {
  writeInputs(saved.constraints, saved.workload);
  if (saved.priority === 'custom' && PRIORITY_KEYS.every(key => Number.isInteger(saved.priorityValues?.[key]) && saved.priorityValues[key] >= 0 && saved.priorityValues[key] <= 100) && PRIORITY_KEYS.some(key => saved.priorityValues[key] > 0)) { $('ranking-mode').value = 'custom'; writePriorityValues(saved.priorityValues); } else if (WEIGHTS[saved.priority]) { $('ranking-mode').value = saved.priority; setPriorityPreset(saved.priority); }
  if (['support', 'support50k', 'coding', 'research', 'custom'].includes(saved.scenario)) $('scenario').value = saved.scenario;
}
// One synchronous calculation per actual input edit; chart draws the same snapshot on the next frame.
function inputSignature() { return JSON.stringify([...['budget','quality','maxLatency','requiredContext','inputTokens','outputTokens','avgRespTokens','ranking-mode',...PRIORITY_KEYS.map(key=>'weight-'+key)].map(id=>$(id).value),$('requireOpenWeights').checked]); }
function queueAnalysis(event) {
  // Number fields also emit change on blur. Do not destroy freshly rendered clickable results twice.
  if (restoring || inputSignature() === lastInputSignature) return;
  const id = event?.target?.id;
  if (id === 'ranking-mode' && WEIGHTS[$('ranking-mode').value]) setPriorityPreset($('ranking-mode').value);
  if (PRIORITY_KEYS.some(key => id === 'weight-' + key)) $('ranking-mode').value = 'custom';
  $('scenario').value = 'custom'; inspectionActive = false; analyze();
}
$('calculator-form').addEventListener('input', queueAnalysis);
$('calculator-form').addEventListener('change', queueAnalysis);
$('calculator-form').addEventListener('submit', event => { event.preventDefault(); inspectionActive = false; analyze(); });
function applySupportExample() { exampleApplied=true; exampleExpanded=false; writeInputs({...DEFAULT_CONSTRAINTS}, SUPPORT_WORKLOAD); $('scenario').value='support50k'; inspectionActive=false; document.body.classList.remove('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded','true'); $('constraints-toggle-text').textContent='Hide constraints'; analyze(); toast('Example applied: 50,000 messages per month.'); }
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
  writeInputs(presets[preset].c, presets[preset].w); inspectionActive = false; analyze();
});
function selectModel(id) {
  if (!analysis?.success || !models.some(model => model.id === id)) return;
  inspectionActive = true; selectedId = id; chart.update({ selectedId }); renderCandidates(); renderRecommendation();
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
  readInputs(); lastInputSignature = inputSignature(); syncExampleCard();
  updateDemoNotice();
  analysis = runCalculator(models, constraints, workload, weights);
  $('input-errors').hidden = analysis.success;
  $('input-errors').textContent = analysis.success ? '' : analysis.errors.join('\n');
  $('workspace-status').textContent = analysis.success ? 'Analysis updated · Live' : 'Check your inputs';
  $('live-update-status').textContent = analysis.success ? `Up to date · ${money(constraints.budget)} budget` : 'Waiting for valid inputs';
  $('live-update-status').dataset.state = analysis.success ? 'ready' : 'invalid';
  if (!analysis.success) {
    $('candidate-rows').replaceChildren(); $('candidate-empty').hidden = false; $('candidate-empty').textContent = 'Correct the highlighted inputs to update your results.'; $('candidate-count').textContent = 'Check inputs'; $('rejected-details').hidden = true; $('analysis-summary').textContent = 'Waiting for valid inputs';
    chart.update({ evaluatedModels: [], paretoFrontier: [], constraints: {}, selectedId: null });
    $('recommendation-content').replaceChildren(node('div', 'Correct your inputs to calculate a recommendation.', 'empty-state')); $('recommendation-note').textContent = 'No recommendation is available for invalid inputs.';
    renderCompare(); announceChange(); return;
  }
  if (!inspectionActive || !selectedId || !models.some(m => m.id === selectedId)) selectedId = analysis.rankedModels[0]?.model.id || null;
  chart.update({ evaluatedModels: analysis.evaluatedModels, paretoFrontier: analysis.paretoFrontier, constraints, selectedId, mode: chartMode });
  renderCandidates(); renderRecommendation(); renderCompare();
  updateDemoNotice();
  $('analysis-summary').textContent = analysis.qualifiedModels.length + ' fit · ' + analysis.paretoFrontier.length + ' Pareto options' + (analysis.unknownModels.length ? ' · ' + analysis.unknownModels.length + ' incomplete' : '');
  saveWorkspace(); announceChange();
}
function fitTag(row) {
  const unknown = row.unknownFields.length > 0;
  const tag = node('span', undefined, 'fit-tag' + (unknown ? ' unknown' : row.qualified ? '' : ' bad'));
  tag.append(icon(unknown ? 'info' : row.qualified ? 'check' : 'close', true), node('span', unknown ? 'Unknown metrics' : row.qualified ? 'Meets limits' : 'Outside limits'));
  return tag;
}
function renderCandidates() {
  if (!analysis?.success) return;
  $('candidate-count').textContent = models.length + ' model' + (models.length === 1 ? '' : 's');
  const host = $('candidate-rows'); host.replaceChildren();
  for (const row of analysis.evaluatedModels) {
    const tr = node('tr'); tr.dataset.modelId = row.model.id; tr.tabIndex = 0; tr.classList.toggle('selected', row.model.id === selectedId); tr.setAttribute('aria-selected', String(row.model.id === selectedId)); tr.setAttribute('aria-label', `${row.model.name}: ${money(row.monthlyCost)} per month, quality ${number(row.model.quality_score)}, response ${seconds(row.estimatedLatency)}. Select to inspect.`);
    tr.addEventListener('click', () => selectModel(row.model.id)); tr.addEventListener('keydown', event => { if (event.target !== tr) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectModel(row.model.id); } });
    const cell = node('td'), name = node('span', undefined, 'model-cell'); name.append(node('span', undefined, 'selection-dot'), node('span', row.model.name)); name.title = row.model.name + (row.model.demo ? ' — fictional demo; not a real benchmark' : ''); if (row.model.demo) name.append(demoTag(row.model)); cell.append(name); tr.append(cell);
    for (const value of [money(row.monthlyCost), number(row.model.quality_score), seconds(row.estimatedLatency)]) tr.append(node('td', value));
    const status = node('td'); status.append(fitTag(row));
    const issues = constraintIssues(row);
    if (issues.length) {
      const reasonText = issues.join(' · ');
      const reasons = node('span', reasonText, 'candidate-reasons');
      status.append(reasons); tr.title = reasonText; status.title = reasonText;
      tr.setAttribute('aria-label', tr.getAttribute('aria-label') + ' ' + reasonText);
    }
    tr.append(status);
    const score = node('td', row.qualified && finite(row.weightedScore) ? number(row.weightedScore * 100) : '—', 'candidate-score'); score.title = row.qualified ? `Rank #${analysis.rankedModels.findIndex(r=>r.model.id===row.model.id)+1} · Weighted fit, not accuracy` : 'Not ranked: hard limits or required evidence not satisfied'; score.setAttribute('aria-label', row.qualified ? `Weighted fit ${score.textContent} out of 100` : 'Not ranked'); tr.append(score);
    const action = node('td'), edit = button('⋯', event => { event.stopPropagation(); editModel(row.model); }, 'row-action'); edit.title = 'Edit ' + row.model.name; edit.setAttribute('aria-label', 'Edit ' + row.model.name); action.append(edit); tr.append(action); host.append(tr);
  }
  $('candidate-empty').hidden = models.length > 0;
  if (!models.length) $('candidate-empty').textContent = 'Add a model to begin comparing your options.';
  $('rejected-details').hidden = analysis.unqualifiedModels.length === 0;
  const unknownCount = analysis.unknownModels.length, rejectedCount = analysis.unqualifiedModels.filter(row => !row.unknownFields.length).length;
  $('rejected-count').textContent = [rejectedCount ? `${rejectedCount} outside limits` : '', unknownCount ? `${unknownCount} with missing evidence` : ''].filter(Boolean).join(' · ');
  $('rejected-models').replaceChildren();
  for (const row of analysis.unqualifiedModels) {
    const item = node('div', undefined, 'rejected-item'); item.append(node('strong', row.model.name)); const reasons = node('ul');
    if (row.unknownFields.length) reasons.append(node('li', 'Add ' + row.unknownFields.map(field => MODEL_FIELDS[field] || field).join(', ') + ' before ranking this model.'));
    const r = row.relaxations;
    if (r.budget > 0) reasons.append(node('li', `Budget: needs ${money(row.monthlyCost)} / month, ${money(r.budget)} above your limit.`));
    if (r.quality > 0) reasons.append(node('li', `Quality: ${number(row.model.quality_score)}, ${number(r.quality)} points below your minimum.`));
    if (r.latency > 0) reasons.append(node('li', `Response: ${seconds(row.estimatedLatency)}, ${seconds(r.latency)} above your limit.`));
    if (r.context > 0) reasons.append(node('li', `Context: ${number(row.model.context_window)} tokens, ${number(r.context)} below your requirement.`));
    if (r.openWeights) reasons.append(node('li', 'Open weights are required; this model is listed as closed.'));
    item.append(reasons, button(row.unknownFields.length ? 'Add missing evidence ↗' : 'Edit model evidence ↗', () => editModel(row.model))); $('rejected-models').append(item);
  }
}

function renderRecommendation() {
  if (!analysis?.success) return;
  const host = $('recommendation-content'); host.replaceChildren();
  const winner = analysis.rankedModels[0];
  const inspected = inspectionActive ? analysis.evaluatedModels.find(row => row.model.id === selectedId) : null;
  const showInspection = inspected && inspected.model.id !== winner?.model.id;
  if (!winner) {
    const empty = node('div', undefined, 'recommendation-empty');
    empty.append(node('span', models.length ? 'NO MATCH YET' : 'EMPTY WORKSPACE', 'eyebrow'), node('h2', models.length ? 'No models meet all hard limits' : 'Add your first model'), node('p', models.length ? 'No model with complete evidence qualifies. Keep essential limits fixed, or review a suggested change below.' : 'Browse the real catalog or enter your own model evidence to start.'));
    if (models.length) {
      const options = relaxationOptions(analysis, constraints).slice(0, 3);
      if (options.length) {
        const choices = node('div', undefined, 'relaxation-options'); choices.append(node('h3','Possible adjustments'));
        const labels = {budget:v=>`Raise monthly budget to ${money(v)}`,minQuality:v=>`Lower minimum quality to ${number(v)} / 100`,maxLatency:v=>`Allow response time of ${seconds(v)}`,requiredContext:v=>`Reduce required context to ${number(v)} tokens`,requiresOpenWeights:()=> 'Allow closed-weight models'};
        for (const option of options) { const item = node('div',undefined,'relaxation-option'); item.append(node('strong',option.row.model.name + (option.row.model.demo ? ' · demo' : ''))); const list=node('ul'); for(const change of option.changes) list.append(node('li',labels[change.key](change.value))); item.append(list,button('Apply these changes',()=>{ writeInputs(option.next,workload); $('scenario').value='custom'; inspectionActive=false; analyze(); },'button secondary compact')); choices.append(item); }
        empty.append(choices,node('p','Options are ordered by fewest limits changed, then monthly cost. Changes are only applied when you choose them.','field-hint'));
      } else empty.append(node('p','Add missing quality, pricing or speed evidence before we can suggest a verified adjustment.','field-hint'));
      empty.append(button('Review all constraint gaps', () => { $('rejected-details').open = true; $('rejected-details').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 'text-button'));
    } else empty.append(button('Browse real models', browseRealModels, 'button primary'),button('Add custom model',()=>editModel(),'button secondary'));
    host.append(empty); if(showInspection) host.append(renderInspected(inspected, winner));
    $('recommendation-note').textContent = 'A model outside your hard limits will never be presented as a fit.'; return;
  }
  if (showInspection) {
    host.append(renderInspected(inspected, winner));
    const top=node('div',undefined,'top-fit-summary'); top.append(node('span','TOP RANKED · RECOMMENDATION','eyebrow'),node('h3',winner.model.name+(winner.model.demo?' · demo':'')),node('p',`${money(winner.monthlyCost)} / mo · ${number(winner.model.quality_score)} quality · ${seconds(winner.estimatedLatency)} response`),button('View recommendation ↗',followRecommendation,'button secondary compact')); host.append(top);
    $('recommendation-note').textContent = 'You are inspecting a selected candidate, not changing the ranking. Hard limits still apply.'; return;
  }
  const main = node('div', undefined, 'recommendation-main');
  const badge = node('span', undefined, 'recommendation-label'); badge.append(icon('check', true), node('span', winner.model.demo ? 'DEMO RECOMMENDATION' : 'RECOMMENDED')); main.append(badge);
  const title = node('h2', undefined, 'recommendation-title'); title.append(document.createTextNode(winner.model.name), node('span', ' fits.', 'light-fit')); main.append(title, node('p', winner.model.demo ? 'Fictional example · invented metrics' : winner.model.source_note ? 'Based on your model evidence' : (winner.model.provider || 'Your candidate'), 'recommendation-subtitle'));
  if (winner.model.demo && isModifiedDemo(winner.model,SAMPLE_MODELS)) main.append(demoTag(winner.model));
  main.append(recommendationMetrics(winner));
  const copy = winner.monthlyCost < constraints.budget ? 'Meets every hard limit with room in your budget.' : 'Meets every hard limit at your monthly budget.'; main.append(node('p', copy, 'recommendation-copy'));
  main.append(node('p', `Rank #1 · Weighted fit ${number(winner.weightedScore*100)}/100`, 'field-hint'));
  const action = button('', () => winner.model.demo ? browseRealModels() : testModel(winner.model), 'button primary recommendation-action'); action.append(icon(winner.model.demo ? 'search' : 'play'), node('span', winner.model.demo ? 'Browse real models' : 'Test in playground')); main.append(action);
  if (models.some(model=>model.demo)) main.append(button('Replace demos with real models ↗', replaceDemoModels, 'text-button replace-demos-action'));
  const headroom = node('div', undefined, 'budget-headroom'), labels = node('div', undefined, 'headroom-labels'), track = node('div', undefined, 'budget-track'), fill = node('span');
  labels.append(node('span', money(winner.monthlyCost) + ' estimated'), node('span', money(Math.max(0, constraints.budget - winner.monthlyCost)) + ' remaining')); fill.style.width = Math.min(100, winner.monthlyCost / constraints.budget * 100) + '%'; track.append(fill); headroom.append(labels, track); main.append(headroom); host.append(main);
  const alternatives = node('section', undefined, 'alternatives'); alternatives.append(node('h3', 'Other tradeoffs'));
  const others = analysis.rankedModels.filter(row => row.model.id !== winner.model.id);
  const options = [];
  const cheap = [...others].filter(row => row.monthlyCost < winner.monthlyCost).sort((a, b) => a.monthlyCost - b.monthlyCost)[0];
  const high = [...others].filter(row => row.model.quality_score > winner.model.quality_score).sort((a, b) => b.model.quality_score - a.model.quality_score)[0];
  if (cheap) options.push([cheap, 'Lower cost']); if (high && high !== cheap) options.push([high, 'Higher quality']);
  if (options.length < 2) for (const row of others) { if (!options.some(([item]) => item === row)) options.push([row, row.estimatedLatency < winner.estimatedLatency ? 'Faster response' : 'Another fit']); if (options.length === 2) break; }
  for (const [row, why] of options) {
    const control = button('', () => selectModel(row.model.id), 'alternative-item'); const name = node('span', undefined, 'alternative-title'); name.append(node('strong', row.model.name + (row.model.demo ? ' (demo)' : '')), document.createTextNode(' — ' + why)); control.append(name, node('span', `${money(row.monthlyCost)} / mo · ${number(row.model.quality_score)} quality · ${seconds(row.estimatedLatency)} response`, 'alternative-meta')); alternatives.append(control);
  }
  if (!options.length) {
    alternatives.append(node('p', 'This is the only model that meets every limit.', 'field-hint'));
    const suggestion = relaxationOptions(analysis, constraints)[0];
    if (suggestion) {
      const labels = {budget:v=>`budget to ${money(v)}`,minQuality:v=>`minimum quality to ${number(v)}`,maxLatency:v=>`response limit to ${seconds(v)}`,requiredContext:v=>`required context to ${number(v)} tokens`,requiresOpenWeights:()=> 'the open-weights requirement'};
      const summary = suggestion.changes.map(change=>labels[change.key](change.value)).join(' and ');
      const hint = node('div',undefined,'single-fit-tip'); hint.append(node('strong','Want more options?'),node('p',`If those limits are flexible, adjust ${summary} to also qualify ${suggestion.row.model.name}${suggestion.row.model.demo?' (demo)':''}.`),button('Review constraint gaps ↗',()=>{ $('rejected-details').open=true; $('rejected-details').scrollIntoView({behavior:'smooth',block:'nearest'}); },'text-button')); alternatives.append(hint);
    } else if (analysis.unknownModels.length) alternatives.append(node('p','Add missing evidence for other models to see more options.','field-hint'));
    else alternatives.append(button('Browse more real models ↗',browseRealModels,'text-button'));
  }
  host.append(alternatives);
  $('recommendation-note').textContent = winner.model.demo ? 'Fictional model, invented prices and performance. Do not use this recommendation for production.' : 'Estimates from supplied evidence. Validate the choice on your own workload.';
}
function recommendationMetrics(row) {
  const metrics=node('div',undefined,'recommendation-metrics'), cost=node('div',undefined,'money'), price=node('strong'); price.append(document.createTextNode(money(row.monthlyCost)),node('small',' / mo'));cost.append(price);
  const quality=node('div');quality.append(node('strong',number(row.model.quality_score)),node('span','quality'));const latency=node('div');latency.append(node('strong',seconds(row.estimatedLatency)),node('span','response'));metrics.append(cost,quality,latency);return metrics;
}
function renderInspected(row, winner) {
  const panel=node('section',undefined,'inspection-main');panel.append(node('span','INSPECTING CANDIDATE','eyebrow'),node('h2',row.model.name,'recommendation-title'),fitTag(row));
  if(row.model.demo) panel.append(demoTag(row.model));panel.append(recommendationMetrics(row));
  panel.append(node('p',row.qualified?`Meets your hard limits · Rank #${analysis.rankedModels.findIndex(r=>r.model.id===row.model.id)+1}`:row.unknownFields.length?'Incomplete evidence — cannot qualify yet.':'Outside your hard limits — not recommended.','recommendation-copy'));
  if(!row.qualified){const list=node('ul',undefined,'inspection-reasons');for(const explanation of row.explanations)list.append(node('li',explanation));panel.append(list);}
  panel.append(button('Edit evidence',()=>editModel(row.model),'button secondary compact'));if(!winner)panel.append(button('Clear selection',followRecommendation,'text-button'));return panel;
}

function allModels() { const merged = new Map(catalog.map(model => [model.id, model])); models.forEach(model => merged.set(model.id, model)); return [...merged.values()]; }
function getComparisonModels() { return [...comparison].map(id => allModels().find(model => model.id === id)).filter(Boolean); }
function onCatalog(rows) { catalog = rows.filter(model => model && typeof model.id === 'string' && typeof model.name === 'string'); $('catalog-status').textContent = `${catalog.length.toLocaleString()} public listings loaded. A listing does not guarantee live availability.`; renderCatalog(); renderComparisonTable(); }
function toggleComparison(model) {
  if (comparison.has(model.id)) comparison.delete(model.id);
  else {
    if (comparison.size >= 6) return toast('Six models are selected. Remove one before adding another.');
    if (!models.some(item => item.id === model.id)) {
      if (models.length >= 100) return toast('Your workspace contains 100 models. Remove one before importing another.');
      models.push({ ...model, demo: false, source_note: model.source_note || 'Public registry listing. Quality and speed are not provided.' });
    }
    comparison.add(model.id);
  }
  analyze();
}
function renderCatalog() {
  const host = $('catalog-list'); host.replaceChildren();
  const q = $('model-search').value.trim().toLowerCase();
  const list = (catalogFilter === 'workspace' ? models : allModels()).filter(model => catalogFilter !== 'free' || (!model.demo && model.free_to_run === true && model.executable === true)).filter(model => (model.name + ' ' + (model.provider || '') + ' ' + model.id).toLowerCase().includes(q));
  if (!list.length) { const empty = node('div', undefined, 'empty-state'); empty.append(node('strong', q ? 'No matching models' : 'Discover real models'), node('p', q ? 'Try a shorter name or another provider.' : 'Load the public catalog to browse model providers and current listings.')); if (!q) empty.append(button('Load public catalog', loadCatalog, 'button secondary')); host.append(empty); return; }
  for (const model of list.slice(0, 150)) {
    const control = button('', () => toggleComparison(model), 'catalog-item' + (comparison.has(model.id) ? ' selected' : '')); control.setAttribute('aria-pressed', String(comparison.has(model.id))); control.dataset.modelId = model.id;
    const check = node('span', comparison.has(model.id) ? '✓' : '', 'catalog-check'), content = node('span'); content.append(node('strong', model.name), node('small', model.demo ? 'Fictional demo · ' + (model.provider || 'Example') : model.provider ? model.provider + ' · ' + model.id : model.id)); control.append(check, content, node('span', model.demo ? demoLabel(model) : model.free_to_run ? 'Free' : 'Listed', 'catalog-badge')); host.append(control);
  }
  if (list.length > 150) host.append(node('p', 'Showing 150 matches. Narrow your search to find a specific model.', 'field-hint'));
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
    ['Quality / 100', row => number(row.model.quality_score)],
    ['Response estimate', row => seconds(row.estimatedLatency)],
    ['Context window', row => finite(row.model.context_window) ? number(row.model.context_window) + ' tokens' : 'Unknown'],
    ['Input / 1M tokens', row => money(row.model.input_price_per_million)],
    ['Output / 1M tokens', row => money(row.model.output_price_per_million)],
    ['First-token time', row => finite(row.model.ttft_ms) ? number(row.model.ttft_ms) + ' ms' : 'Unknown'],
    ['Generation speed', row => finite(row.model.output_tokens_per_second) ? number(row.model.output_tokens_per_second) + ' tokens / s' : 'Unknown'],
    ['Open weights', row => row.model.open_weights === true ? 'Yes' : row.model.open_weights === false ? 'No' : 'Unknown'],
    ['Fits your constraints', row => fitTag(row)],
    ['Weighted fit / 100', row => row.qualified && finite(row.weightedScore) ? number(row.weightedScore * 100) : 'Not ranked'],
    ['Evidence', row => row.model.source_note || (row.model.demo ? 'Fictional sample data' : 'User-supplied estimates')]
  ];
  for (const [label, getter] of attributes) { const tr = node('tr'); const th = node('th', label); th.scope = 'row'; tr.append(th); for (const row of rows) { const td = node('td'); const value = getter(row); typeof value === 'string' ? td.textContent = value : td.append(value); tr.append(td); } body.append(tr); }
  const actions = node('tr'); actions.append(node('th', 'Actions')); for (const model of selected) { const td = node('td'), buttons = node('div', undefined, 'table-actions'); buttons.append(button('Edit evidence ↗', () => editModel(model)), button('Inspect ↗', () => { selectModel(model.id); navigate('select'); })); if (!model.demo && model.free_to_run) buttons.append(button('Test live ↗', () => testModel(model))); td.append(buttons); actions.append(td); } body.append(actions); table.append(body); wrap.append(table); host.append(wrap);
}
async function loadCatalog() { const control = $('catalog-refresh'); control.disabled = true; $('catalog-status').textContent = 'Loading public model listings…'; try { const rows = await lab.refreshCatalog(); if (rows === null) $('catalog-status').textContent = catalog.length ? 'Refresh failed. Showing the last loaded catalog. Check the backend status in Playground.' : 'Catalog unavailable. Open Playground for the connection status, or start your FastAPI backend on port 8000.'; else if (catalog.length) { catalogFilter = 'all'; updateCatalogFilter(); renderCatalog(); } else $('catalog-status').textContent = 'The public catalog returned no models. Try refreshing later.'; } catch (error) { $('catalog-status').textContent = error.message || 'Cannot load the catalog. Check your backend connection.'; } finally { control.disabled = false; } }
function updateDemoNotice() {
  const demos = models.filter(model => model.demo).length;
  const hasDemos = demos > 0;
  $('data-notice').lastElementChild.textContent = !models.length ? 'No models yet' : demos === models.length ? 'Fictional demo data' : hasDemos ? 'Includes fictional demos' : 'Your model evidence';
  $('demo-title').textContent = hasDemos ? `${demos} fictional demo model${demos === 1 ? '' : 's'} in your workspace` : models.length ? 'Your model workspace' : 'Start with real model listings';
  $('demo-description').textContent = hasDemos ? 'Atlas, Nova, Arc and Sage are fictional examples with invented metrics. Edit a demo to experiment, or remove examples and add real listings. Demo results are not real benchmarks.' : 'Search the public catalog or add your own model. Real listings include provider prices and specifications, but quality and speed may need your own evidence.';
  $('remove-demos').hidden = !hasDemos;
  $('replace-demo-confirm').disabled = !models.some(model=>!model.demo);
  if (!hasDemos) $('replace-demo-flow').hidden=true;
  $('restore-demos').hidden = SAMPLE_MODELS.every(sample => models.some(model => model.id === sample.id));
}
function browseRealModels() { navigate('compare'); $('model-search').value = ''; if (catalog.length) { catalogFilter = 'all'; updateCatalogFilter(); renderCatalog(); } else loadCatalog(); $('model-search').focus(); }
$('browse-real').onclick = browseRealModels;
function replaceDemoModels() {
  // Do not delete edited demos or custom evidence just by navigating to the catalog.
  $('replace-demo-flow').hidden=false;
  browseRealModels();
}
function removeDemoModels() {
  const ids = new Set(models.filter(model => model.demo).map(model => model.id));
  models = models.filter(model => !ids.has(model.id)); comparison = new Set([...comparison].filter(id => !ids.has(id))); if (ids.has(selectedId)) selectedId = null;
  $('replace-demo-flow').hidden=true; analyze(); toast('Fictional demo models removed. Your real and custom models are unchanged.');
}
$('remove-demos').onclick = removeDemoModels;
$('replace-demo-confirm').onclick = () => { if (models.some(model=>!model.demo)) removeDemoModels(); };
$('replace-demo-cancel').onclick = () => { $('replace-demo-flow').hidden=true; };
$('restore-demos').onclick = () => {
  const missing = SAMPLE_MODELS.filter(sample => !models.some(model => model.id === sample.id));
  if (models.length + missing.length > 100) return toast('Your workspace is full. Remove a model before restoring examples.');
  models.push(...structuredClone(missing));
  if (!comparison.size) comparison = new Set(models.filter(model => model.demo).slice(0, 2).map(model => model.id));
  analyze(); toast('Fictional examples restored. Existing models were not changed.');
};
$('catalog-refresh').onclick = loadCatalog;
$('model-search').addEventListener('input', renderCatalog);
function updateCatalogFilter() { document.querySelectorAll('[data-catalog-filter]').forEach(control => { const active = control.dataset.catalogFilter === catalogFilter; control.classList.toggle('active', active); control.setAttribute('aria-pressed', String(active)); }); }
document.querySelectorAll('[data-catalog-filter]').forEach(control => control.onclick = () => { catalogFilter = control.dataset.catalogFilter; updateCatalogFilter(); renderCatalog(); });
$('search-shortcut').onclick = () => { navigate('compare'); $('model-search').focus(); };
document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (document.querySelector('dialog[open]')) return; navigate('compare'); $('model-search').focus(); } });
async function testModel(model) { navigate('playground'); await lab.openWithModel(model); }
$('compare-test').onclick = async () => { navigate('playground'); await lab.useComparisonSelection(); };

const formModelKeys = { 'model-input-price': 'input_price_per_million', 'model-output-price': 'output_price_per_million', 'model-quality': 'quality_score', 'model-ttft': 'ttft_ms', 'model-speed': 'output_tokens_per_second', 'model-context': 'context_window' };
function editModel(model = null) {
  $('model-form').reset(); $('model-demo-warning').hidden = !model?.demo; $('model-form-error').hidden = true; $('model-edit-id').value = model?.id || ''; $('model-dialog-title').textContent = model ? 'Edit model evidence' : 'Add a model';
  $('model-name').value = model?.name || ''; $('model-provider').value = model?.provider || ''; $('model-source').value = model?.source_note || '';
  for (const [id, key] of Object.entries(formModelKeys)) $(id).value = finite(model?.[key]) ? model[key] : '';
  $('model-open').value = typeof model?.open_weights === 'boolean' ? String(model.open_weights) : '';
  $('model-remove')?.remove();
  if (model) { const remove = button('Remove model', () => { models = models.filter(item => item.id !== model.id); comparison.delete(model.id); if (selectedId === model.id) selectedId = null; $('model-dialog').close(); analyze(); toast(model.name + ' removed from this workspace.'); }, 'text-button model-remove'); remove.id = 'model-remove'; $('model-form').querySelector('.modal-actions').prepend(remove); }
  openDialog('model-dialog');
}
$('add-model').onclick = () => editModel(); $('compare-add-model').onclick = () => editModel();
$('model-form').addEventListener('submit', event => {
  event.preventDefault();
  const old = models.find(model => model.id === $('model-edit-id').value) || allModels().find(model => model.id === $('model-edit-id').value);
  if (!old && models.length >= 100) { $('model-form-error').textContent = 'Your workspace can hold up to 100 models. Remove one before adding another.'; $('model-form-error').hidden = false; return; }
  const model = { ...old, id: old?.id || 'custom/' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)), name: $('model-name').value.trim(), provider: $('model-provider').value.trim() || 'Custom', demo: old?.demo === true, source_note: $('model-source').value.trim() || (old?.demo ? 'Edited fictional sample' : 'User-supplied estimates') };
  for (const [id, key] of Object.entries(formModelKeys)) model[key] = $(id).value === '' ? null : $(id).valueAsNumber;
  model.open_weights = $('model-open').value === '' ? null : $('model-open').value === 'true';
  const errors = validateModel(model, { allowUnknown: true });
  if (errors.length) { $('model-form-error').textContent = errors.join(' '); $('model-form-error').hidden = false; return; }
  const index = models.findIndex(item => item.id === model.id); if (index < 0) models.push(model); else models[index] = model;
  selectedId = model.id; inspectionActive = true; $('model-dialog').close(); analyze(); toast(model.name + ' saved to your workspace.');
});

function getEvidence() {
  if (!analysis?.success) throw Error('Correct the calculator inputs in Select first.');
  const candidates = analysis.evaluatedModels.filter(row => row.unknownFields.length === 0 && typeof row.model.open_weights === 'boolean').map(row => ({ id: row.model.id, name: row.model.name, provider: row.model.provider || 'Custom', demo: row.model.demo === true, cost: row.monthlyCost, quality: row.model.quality_score, latency: row.estimatedLatency, context: row.model.context_window, open_weights: row.model.open_weights }));
  return { candidates, budget: constraints.budget, min_quality: constraints.minQuality, max_latency: constraints.maxLatency, required_context: constraints.requiredContext, requires_open_weights: constraints.requiresOpenWeights, weights: { ...weights }, use_ai: false };
}
function download(filename, content, type) { const url = URL.createObjectURL(new Blob([content], { type })); const link = node('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
$('export-json').onclick = () => { if (!analysis?.success) return; download('constraint-scenario.json', JSON.stringify({ version: 9, exported_at: new Date().toISOString(), includes_illustrative_data: models.some(model => model.demo), constraints, workload, weights, models, results: analysis.evaluatedModels, pareto_model_ids: analysis.paretoFrontier.map(row => row.model.id), comparison: [...comparison] }, null, 2), 'application/json'); $('export-dialog').close(); };
function csvCell(value) { let text = value === null || value === undefined ? '' : String(value); if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; }
$('export-csv').onclick = () => { if (!analysis?.success) return; const rows = [['Model', 'Provider', 'Monthly cost USD', 'Quality', 'Estimated response seconds', 'Context tokens', 'Qualified', 'Missing metrics', 'Failed constraints', 'Evidence type', 'Source']]; analysis.evaluatedModels.forEach(row => rows.push([row.model.name, row.model.provider, row.monthlyCost, row.model.quality_score, row.estimatedLatency, row.model.context_window, row.qualified, row.unknownFields.join('; '), row.failedConstraints.join('; '), row.model.demo ? 'Illustrative example' : 'Supplied estimate', row.model.source_note])); download('constraint-results.csv', '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8'); $('export-dialog').close(); };

$('constraints-toggle').onclick = () => { const collapsed = document.body.classList.toggle('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded', String(!collapsed)); };
if (matchMedia('(max-width: 760px)').matches) { document.body.classList.add('constraints-collapsed'); $('constraints-toggle').setAttribute('aria-expanded', 'false'); }
$('constraints-toggle').addEventListener('click',()=>{$('constraints-toggle-text').textContent=document.body.classList.contains('constraints-collapsed')?'Edit constraints':'Hide constraints';});
$('constraints-toggle-text').textContent=document.body.classList.contains('constraints-collapsed')?'Edit constraints':'Hide constraints';
let pointerFrame = null;
$('recommendation-panel').addEventListener('pointermove', event => { if (!matchMedia('(hover: hover)').matches || document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches || pointerFrame !== null) return; pointerFrame = requestAnimationFrame(() => { const panel = $('recommendation-panel'), r = panel.getBoundingClientRect(); panel.style.setProperty('--pointer-x', event.clientX - r.left + 'px'); panel.style.setProperty('--pointer-y', event.clientY - r.top + 'px'); pointerFrame = null; }); });

analyze();
lab = initLab({ guestMode, getApiBase: () => apiBase, getEvidence, getComparisonModels, onCatalog, onToast: toast, onBenchmarkEvidence: reviewBenchmarkEvidence });
updateCatalogFilter();
navigate(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'select');


function reviewBenchmarkEvidence(row, data) {
  const listed = allModels().find(m => m.id === row.model) || lab.getCatalog().find(m => m.id === row.model);
  const expected = row.model.replace(/:free$/, '');
  if (!listed || row.model === 'openrouter/free' || !row.eligible_for_ranking || !row.effective_models?.length || row.effective_models.some(id => id.replace(/:free$/, '') !== expected)) {
    toast('This run did not establish evidence for one fixed listed model. Choose a fixed endpoint and complete its benchmark.'); return;
  }
  const note = `Benchmark ${data.dataset_name || 'golden set'}; ${row.completed}/${row.total} cases; ${new Date().toISOString().slice(0,10)}; subjective/mixed grade; judge: ${(row.judge_models || []).join(', ') || 'exact match'}; review metrics.`;
  editModel({...listed, quality_score: row.mean_quality, ttft_ms: finite(row.mean_ttft_ms) ? row.mean_ttft_ms : null, output_tokens_per_second: null, source_note: note.slice(0,400)});
  toast('Review the evidence before saving. Exact generation speed and license status may still be unknown.');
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
    for(const row of options){const line=node('div',undefined,'release-change');line.append(node('strong',row.model.name),node('span',`${money(current.monthlyCost-row.monthlyCost)} estimated monthly saving · quality ${number(row.model.quality_score)} · ${seconds(row.estimatedLatency)}`));releaseBody.append(line);}
  }
}
for(const mode of tools) tabs.append(button(mode,()=>releaseSwitch(mode),'button secondary'));
releasePanel.append(releaseTitle,releaseIntro,tabs,releaseBody,releaseStatus);$('evaluations-view').append(releasePanel);releaseSwitch(tools[0]);
const pdfButton=button('Print / Save as PDF',()=>{
  if(!analysis?.success)return;
  let report=$('print-report');if(report)report.remove();report=node('section');report.id='print-report';
  report.append(node('h1','Constraint — Model selection report'),node('p',new Date().toISOString()),node('p',`Budget ${money(constraints.budget)} · Minimum quality ${constraints.minQuality} · Maximum latency ${constraints.maxLatency}s · Context ${constraints.requiredContext} · Open weights ${constraints.requiresOpenWeights?'required':'optional'}`),node('p',`Monthly workload: ${workload.inputTokens} input tokens · ${workload.outputTokens} output tokens · ${workload.avgResponseTokens} average response tokens`));
  report.append(node('h2','Recommended candidate'),node('p',analysis.rankedModels[0]?.model.name||'No qualified model'));
  for(const row of analysis.evaluatedModels){report.append(node('h3',row.model.name),node('p',`${row.qualified?'Qualified':'Not qualified'} · ${money(row.monthlyCost)} / mo · Quality ${number(row.model.quality_score)} · ${seconds(row.estimatedLatency)}`),node('p',row.model.demo?'Illustrative model':row.model.source_note||'User evidence'),node('p',row.failedConstraints.join(', ')||'No failed constraints'));}
  report.append(node('p','Estimates and subjective grades are not guarantees of actual workload quality.'));document.body.append(report);$('export-dialog').close();window.print();
},'button secondary');$('export-dialog').querySelector('.export-options').append(pdfButton);

if(accountId){
  import('./account.js').then(({mountAccount})=>mountAccount({
    id:accountId, storageKey:STORAGE, getWorkspace:()=>({models,comparison:[...comparison],selectedId,constraints,workload,priority:$('ranking-mode').value,priorityValues:readPriorityValues(),scenario:$('scenario').value,exampleApplied}),
    hasActiveJob:()=>lab.hasActiveJob() || releaseBusy, toast, node, button
  })).catch(()=>toast('Account tools unavailable. Refresh the page.'));
}

// Optional guided tour; the calculator remains independent of onboarding.
if (typeof mountOnboarding === "function") mountOnboarding({ navigate, openDialog, guestMode });

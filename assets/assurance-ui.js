import { DEFAULT_EVIDENCE_POLICY } from './evidence-policy.js';
import { $, element as el, action, input, select, details, table, request } from './ui-kit.js';

const clone = value => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const COST_LINES = [
  ['monthlyEvalCost', 'Evaluation'], ['monthlyInfraCost', 'Infrastructure'],
  ['monthlyComplianceCost', 'Compliance'], ['monthlyOpsCost', 'Operations'],
  ['fineTuneCost', 'Fine-tuning']
];

export function mountAssuranceUI({ getState, getApiBase, onChange, onEvidence, onValidate, onShortlist, navigate }) {
  let policy = { ...clone(DEFAULT_EVIDENCE_POLICY), asOf: now() };
  const form = $('calculator-form');
  const fieldset = el('fieldset', undefined, 'assurance-control');
  fieldset.id = 'assurance-control';
  fieldset.append(el('legend', 'Decision standard'));
  const mode = select('Evidence required to qualify', 'assurance-mode', [
    ['explore', 'Explore supplied estimates'], ['strict', 'Require complete decision evidence']
  ]);
  const explanation = el('p', undefined, 'field-hint');
  explanation.id = 'assurance-help';
  mode.control.setAttribute('aria-describedby', explanation.id);
  fieldset.append(mode.wrap, explanation);
  const targets = details('Evidence requirements', { id: 'assurance-targets' });
  const controls = {};
  const groups = [
    ['quality', 'Quality evidence', [
      ['minSamples', 'Minimum evaluated cases', 'number', 30, 1, 1000000, 1],
      ['maxAgeDays', 'Maximum age (days)', 'number', 180, 0, 3650, 1],
      ['minConfidence', 'Minimum interval confidence', 'number', .95, .5, .9999, .01],
      ['requireInterval', 'Require a reported confidence interval', 'checkbox', true],
      ['requireEndpoint', 'Require exact endpoint identity', 'checkbox', true]
    ]],
    ['latency', 'Latency evidence', [
      ['minSamples', 'Minimum successful response samples', 'number', 100, 1, 1000000, 1],
      ['maxAgeDays', 'Maximum age (days)', 'number', 30, 0, 3650, 1],
      ['requireInterval', 'Require a supported uncertainty interval', 'checkbox', false],
      ['requireEndpoint', 'Require exact endpoint identity', 'checkbox', true],
      ['requireLoad', 'Require matching measured load', 'checkbox', true]
    ]],
    ['pricing', 'Price observation', [
      ['maxAgeDays', 'Maximum age (days)', 'number', 7, 0, 3650, 1],
      ['requireSource', 'Require attributable pricing source', 'checkbox', true]
    ]]
  ];
  for (const [group, title, fields] of groups) {
    const section = el('fieldset', undefined, 'assurance-target-group');
    section.append(el('legend', title));
    controls[group] = {};
    for (const [key, label, type, value, min, max, step] of fields) {
      const f = input(label, 'assurance-' + group + '-' + key, { type, value: type === 'checkbox' ? '' : value, min, max, step });
      if (type === 'checkbox') { f.control.checked = value; f.wrap.classList.add('checkbox-field'); }
      controls[group][key] = f.control; section.append(f.wrap);
    }
    targets.body.append(section);
  }
  const conservative = input('Use supported lower-quality / upper-latency bounds', 'assurance-conservative', { type: 'checkbox' });
  conservative.wrap.classList.add('checkbox-field');
  const asOf = input('Review time (ISO UTC)', 'assurance-asof', { value: policy.asOf });
  asOf.control.maxLength = 40;
  targets.body.append(conservative.wrap, asOf.wrap, action('Refresh review time', () => {
    asOf.control.value = now(); onChange();
  }, 'text-button'), el('p', 'Requirements are your review policy. Sample thresholds and complete metadata do not certify model accuracy. Independent approval is enforced in the team service workflow.', 'field-hint'));
  fieldset.append(targets.root); form.prepend(fieldset);

  const summary = el('section', undefined, 'assurance-summary');
  summary.id = 'assurance-summary'; summary.setAttribute('aria-label', 'Evidence readiness');
  const summaryCopy = el('div'), summaryTitle = el('strong'), summaryText = el('p', undefined, 'field-hint');
  summaryText.setAttribute('role', 'status'); summaryText.setAttribute('aria-live', 'polite');
  summaryCopy.append(summaryTitle, summaryText);
  const inspectButton = action('Inspect evidence readiness', () => openReadiness(), 'text-button');
  summary.append(summaryCopy, inspectButton);
  document.querySelector('.analysis-heading').after(summary);

  const shortlistBar = el('div', undefined, 'shortlist-bar'); shortlistBar.id = 'shortlist-bar';
  const shortText = el('span'); shortText.setAttribute('role', 'status');
  const validate = action('Validate shortlist', onShortlist, 'button primary compact'); validate.id = 'validate-shortlist';
  shortlistBar.append(shortText, validate); document.querySelector('.candidate-heading').after(shortlistBar);

  const costNote = el('div', undefined, 'cost-coverage-note'); costNote.id = 'cost-coverage-note';
  const costCopy = el('p', undefined, 'field-hint');
  costNote.append(costCopy, action('Review operating costs', () => {
    $('realism-assumptions').open = true; $('realism-assumptions').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    $('assume-monthlyEvalCost').focus();
  }, 'text-button')); $('workload-levers').append(costNote);

  const dialog = el('dialog', undefined, 'modal assurance-dialog'); dialog.id = 'assurance-dialog';
  dialog.setAttribute('aria-labelledby', 'assurance-dialog-title');
  const heading = el('div', undefined, 'modal-heading'), title = el('h2', 'What supports this decision?'); title.id = 'assurance-dialog-title';
  heading.append(title, action('Close', () => dialog.close()));
  const chooser = select('Inspect a candidate', 'assurance-candidate', []), body = el('div');
  chooser.control.onchange = drawReadiness;
  dialog.append(heading, chooser.wrap, body); document.body.append(dialog);

  const build = el('section', undefined, 'build-status'); build.id = 'build-status';
  const buildText = el('span', 'Frontend 15.5 · checking API'); buildText.setAttribute('role', 'status');
  const buildCheck = action('Check connection', checkBuild, 'text-button');
  build.append(buildText, buildCheck); $('main').append(build);

  function readPolicy() {
    const result = { ...clone(policy), mode: mode.control.value, asOf: asOf.control.value.trim(), useConservativeBounds: conservative.control.checked };
    for (const [group, fields] of Object.entries(controls)) {
      result[group] = { ...result[group] };
      for (const [key, c] of Object.entries(fields)) result[group][key] = c.type === 'checkbox' ? c.checked : c.valueAsNumber;
    }
    return result;
  }
  function writePolicy(value, { reset = false } = {}) {
    if (!value && !reset) return;
    const defaults = clone(DEFAULT_EVIDENCE_POLICY);
    policy = { ...defaults, ...(value || {}), asOf: value?.asOf || now() };
    for (const group of ['quality', 'latency', 'pricing']) policy[group] = { ...defaults[group], ...value?.[group] };
    mode.control.value = policy.mode || 'explore'; asOf.control.value = policy.asOf;
    conservative.control.checked = policy.useConservativeBounds === true;
    for (const [group, fields] of Object.entries(controls)) for (const [key, c] of Object.entries(fields)) {
      if (c.type === 'checkbox') c.checked = policy[group][key] === true;
      else c.value = policy[group][key];
    }
  }
  function render() {
    const s = getState(), rows = s.analysis?.evaluatedModels || [], activePolicy = s.constraints?.evidencePolicy || readPolicy();
    const ready = rows.filter(row => row.evidenceReadiness?.ready).length;
    const incomplete = rows.filter(row => row.evidenceReadiness && !row.evidenceReadiness.ready).length;
    explanation.textContent = mode.control.value === 'strict'
      ? 'Incomplete or stale evidence blocks qualification before ranking. Review the unmet requirement to move forward.'
      : 'Estimates can be explored. Evidence completeness is shown separately and must be reviewed before service approval.';
    const legacy = s.sharedLocked && !s.constraints.evidencePolicy;
    summaryTitle.textContent = legacy ? 'Original locked decision' : activePolicy.mode === 'strict' ? 'Evidence requirements enforced' : 'Exploration · supplied evidence';
    summaryText.textContent = !s.analysis?.success ? 'Waiting for valid current inputs.' : legacy ? 'This snapshot retains its original engine. Unlock a copy to apply the current evidence requirements.' : rows.length ? `${ready} / ${rows.length} satisfy the evidence checklist${incomplete ? ' · ' + incomplete + ' need attention' : ''}.` : 'Import a candidate, then attach attributable measurements.';
    if(!legacy&&activePolicy.useConservativeBounds)summaryText.textContent+=' Conservative bounds active: quality lower / response upper. Point estimates remain in the evidence record.';
    if(!legacy&&activePolicy.asOf)summaryText.textContent+=' Reviewed as of '+activePolicy.asOf.replace('T',' ').slice(0,19)+' UTC.';
    summary.dataset.state = incomplete ? 'incomplete' : ready ? 'ready' : 'empty';
    inspectButton.disabled = !rows.length;
    const ids = new Set(s.shortlist || []), shortlisted = s.models.filter(m => ids.has(m.id) && !m.demo);
    shortText.textContent = shortlisted.length ? `${shortlisted.length} shortlisted · one golden set for every candidate` : 'Shortlist real models to validate them together.';
    validate.disabled = !shortlisted.length || shortlisted.length > 6 || !s.analysis?.success;
    validate.textContent = shortlisted.length ? `Validate shortlist (${shortlisted.length})` : 'Validate shortlist';
    const excluded = COST_LINES.filter(([key]) => !(s.workload?.[key] > 0)).map(([, name]) => name);
    costCopy.textContent = excluded.length ? `Not included in this estimate: ${excluded.join(', ')}. $0 means excluded; add your own amounts where applicable.` : 'Your estimate includes entered evaluation, infrastructure, compliance, operations and fine-tuning costs.';
    if (dialog.open) drawReadiness();
  }
  function openReadiness(modelId) {
    const rows = getState().analysis?.evaluatedModels || [];
    chooser.control.replaceChildren();
    for (const r of rows) chooser.control.append(new Option(r.model.name, r.model.id));
    chooser.control.value = rows.find(r => r.model.id === (modelId || getState().selectedId))?.model.id || rows[0]?.model.id || '';
    drawReadiness(); if (!dialog.open) dialog.showModal();
  }
  function drawReadiness() {
    const row = getState().analysis?.evaluatedModels?.find(r => r.model.id === chooser.control.value);
    body.replaceChildren(); if (!row) { body.append(el('p', 'Choose a candidate with a current analysis.')); return; }
    const r = row.evidenceReadiness;
    if (!r) { body.append(el('p', 'This locked result uses an earlier engine. Preserve its original record or unlock a copy to reassess current evidence requirements.')); return; }
    body.append(el('code', row.model.id), el('p', r.ready ? 'The declared evidence checklist is complete.' : 'Evidence requirements remain unmet.', 'operation-state'), el('p', 'Review time: ' + (r.asOf || 'Not supplied') + ' · Metadata is attributable as supplied; this is not an independent audit.', 'field-hint'));
    if (r.reasons?.length) body.append(table(['Metric', 'Unmet requirement', 'Next action'], r.reasons.map(reason => [reason.dimension ? reason.metric + ' / ' + reason.dimension : reason.metric, reason.detail, reason.action])));
    else body.append(el('p', 'Review the underlying samples and validation set, then obtain independent service approval.'));
    const actions = el('div', undefined, 'research-actions');
    actions.append(action('Attach or review evidence', () => { dialog.close(); onEvidence(row.model); }, 'button primary compact'));
    if (!row.model.demo) actions.append(action('Validate this model', () => { dialog.close(); onValidate(row.model); }));
    actions.append(action('Open decision reviews', () => { dialog.close(); navigate('decisions'); }, 'text-button')); body.append(actions);
  }
  async function checkBuild() {
    buildCheck.disabled = true; buildText.textContent = 'Frontend 15.5 · checking API';
    try {
      const health = await request(getApiBase(), '/health', undefined, { timeout: 12000 });
      const version = String(health.version || 'unknown');
      const match = version === '15.0' || version.startsWith('15.0.');
      build.dataset.state = match ? 'ready' : 'mismatch';
      buildText.textContent = match ? `Frontend 15.5 validation first · API ${version} · ${health.build_revision==='15.5-validation-first'?'matching validation-first build':'compatible API; deploy 15.5 update for matching build'}` : `Frontend 15.5 · API ${version}. Update the backend to the matching release, then hard-refresh.`;
    } catch {
      build.dataset.state = 'offline'; buildText.textContent = 'Frontend 15.5 · API unavailable. Local analysis works; check the server address in Settings.';
    } finally { buildCheck.disabled = false; }
  }
  writePolicy(policy); render(); checkBuild();
  return { readPolicy, writePolicy, render, openReadiness, checkBuild };
}

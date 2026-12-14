import {scoreInterval} from './engine/score-uncertainty.js';
import {candidateReadiness} from './engine/discovery-readiness.js';
/* Dependency-free, data-driven tradeoff plots. Decorative artwork is not used as data. */
const NS = 'http://www.w3.org/2000/svg';
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const svgNode = (tag, attributes = {}, text) => {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
};
const textNode = (text, x, y, attributes = {}) => svgNode('text', { x, y, ...attributes }, text);
const formatNumber = value => {
  if (!finite(value)) return 'Unknown';
  if (Math.abs(value) >= 1e9) return (value / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'B';
  if (Math.abs(value) >= 1e6) return (value / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'M';
  if (Math.abs(value) >= 1e3) return (value / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
};
const qualityValue = row => row.effectiveQuality === undefined ? row.model.quality_score : row.effectiveQuality;
const MAX_PLOT_POINTS = 800;
const compatibleMetric=(row,c)=>!row.unknownFields?.includes('quality_scale')&&!row.unknownFields?.includes('quality_protocol')&&(!c.qualityScale||(row.qualityEvidence||row.model.quality_evidence||{}).scale===c.qualityScale);
const qualityInterval=(row,c)=>scoreInterval(row,c,{quality:.4,cost:.3,latency:.3}).axes.quality;
const money = value => finite(value) ? '$' + value.toLocaleString('en-US', { maximumFractionDigits: 4 }) : 'Unknown';
// Draw response uncertainty only when the engine validated the interval against
// the selected statistic, sample count and exact accepted workload. A provider's
// P50/P90/P99 summary is not a confidence interval for this response time.
const responseInterval = row => {
  if (!['empirical_distribution', 'observed_workload'].includes(row.latencyMode)) return null;
  const metric = row.evidenceReadiness?.metrics?.latency;
  return metric?.scopeValid && metric.interval?.valid ? metric.interval : null;
};

export function constraintIssues(row) {
  const r = row.relaxations || {};
  const known = {
    Evidence: 'The evidence checklist is incomplete; changing weights cannot qualify this model',
    Availability: 'Endpoint is marked expired, retired or withdrawn in this catalog snapshot; refresh or replace it',
    Budget: `Budget: ${money(r.budget)} over`,
    minQuality: `Quality: ${formatNumber(r.quality)} points below minimum`,
    maxLatency: `Latency: ${formatNumber(r.latency)}s over limit`,
    requiredContext: `Context: ${formatNumber(r.context)} tokens short`,
    requiresOpenWeights: 'Open weights required'
  };
  const fields = {evidence_policy:'attributable evidence required by your review policy',input_price_per_million:'input price',output_price_per_million:'output price',quality_score:'quality',ttft_ms:'first-token time',output_tokens_per_second:'generation speed',context_window:'context',open_weights:'open-weights status',monthlyCost:'cost',estimatedLatency:'latency',quality_scale:'comparable evaluation scale'};
  const issues = (row.failedConstraints || []).map(key=>{if(key.startsWith('quality:')){const dim=key.slice(8),check=row.qualityChecks?.find(x=>x.dimension===dim);return `${dim.replaceAll('_',' ')}: ${formatNumber(check?.gap)} points below its minimum`;}return known[key]||key;});
  if (row.unknownFields?.length) issues.push('Missing: ' + row.unknownFields.map(key=>fields[key] || (key.startsWith('quality_dimensions.')?key.replace('quality_dimensions.','').replace('.scale',' evidence scale').replaceAll('_',' '):key)).join(', '));
  if (row.failedConstraints?.includes('Evidence')) for (const reason of row.evidenceReadiness?.reasons?.slice(0, 3) || []) issues.push(reason.detail);
  return issues;
}

const STYLES = `
.tradeoff-chart{position:relative;min-width:0;isolation:isolate;}
.tradeoff-chart .chart-svg{display:block;width:100%;height:calc(100% - var(--chart-tools-height,32px));overflow:visible;font-family:inherit;touch-action:pan-y;}
.tradeoff-chart.is-3d .chart-svg{touch-action:none;cursor:grab;}
.tradeoff-chart.is-dragging .chart-svg{cursor:grabbing;}
.tradeoff-chart .chart-tools{min-height:32px;display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0;padding-bottom:4px;}
.tradeoff-chart .chart-tools button{min-width:28px;min-height:28px;padding:3px 8px;font:inherit;font-size:11px;line-height:1.5;border:1px solid var(--line,#36454e);border-radius:5px;background:var(--panel,#172027);color:var(--ink,#eef8ff);cursor:pointer;}
.tradeoff-chart .chart-tools button:disabled{opacity:.5;cursor:default;}
.tradeoff-chart .chart-tools button[aria-pressed=true]{border-color:var(--cyan,#45d4e6);background:var(--field,#22313b);}
.tradeoff-chart .chart-tools button:focus-visible{outline:2px solid var(--cyan,#45d4e6);outline-offset:2px;}
.tradeoff-chart .chart-summary{font-size:10px;color:var(--muted,#a2b0b8);margin-left:auto;text-align:right;}
@media(pointer:coarse){.tradeoff-chart .chart-tools button{min-width:44px;min-height:44px;}}
.tradeoff-chart .chart-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
.tradeoff-chart .chart-ci{stroke:var(--cyan,#45d4e6);stroke-width:2;opacity:.9;vector-effect:non-scaling-stroke;pointer-events:none;fill:none;}
.tradeoff-chart .chart-ci-underlay{stroke:var(--cyan,#45d4e6);stroke-width:8;opacity:.16;vector-effect:non-scaling-stroke;pointer-events:none;}
.tradeoff-chart .chart-point.is-unknown .point-dot{fill:var(--plot-bg,#172027);stroke:var(--cyan,#45d4e6);stroke-width:2;}
.tradeoff-chart .chart-point.is-selected .point-dot{stroke-width:2.5;}
.tradeoff-chart .chart-brush{stroke:var(--cyan,#45d4e6);stroke-width:1;fill:var(--cyan,#45d4e6);fill-opacity:.1;pointer-events:none;}
.tradeoff-chart.is-brush .chart-svg{cursor:crosshair;touch-action:none;}
.tradeoff-chart .chart-point.is-dimmed{opacity:.25;}
.tradeoff-chart .chart-grid{stroke:var(--plot-grid,var(--line,#333d45));stroke-width:1;vector-effect:non-scaling-stroke;}
.tradeoff-chart .chart-axis{stroke:var(--muted,#8b9da8);stroke-width:1;vector-effect:non-scaling-stroke;}
.tradeoff-chart .chart-tick{fill:var(--muted,#9baab2);font-size:10.5px;font-variant-numeric:tabular-nums;}
.tradeoff-chart .chart-axis-label{fill:var(--muted,#9baab2);font-size:11px;}
.tradeoff-chart .chart-boundary{stroke:var(--cyan,#45d4e6);stroke-width:1.1;stroke-dasharray:4 4;opacity:.75;vector-effect:non-scaling-stroke;}
.tradeoff-chart .chart-point{cursor:pointer;outline:none;transition:transform .24s cubic-bezier(.2,.7,.2,1);}
.tradeoff-chart.is-dragging .chart-point{transition:none;}
.tradeoff-chart .chart-point .point-dot{fill:var(--muted,#9baab2);stroke:var(--plot-bg,#172027);stroke-width:1.4;transition:r .18s,fill .18s;}
.tradeoff-chart .chart-point.is-qualified .point-dot{fill:var(--cyan,#55d0e3);}
.tradeoff-chart .chart-point.is-rejected .point-dot{fill:var(--danger,#de8d84);opacity:.8;}
.tradeoff-chart .chart-point.is-selected .point-dot{fill:var(--blue,#4285ff);r:6;stroke:var(--cyan,#69d8ed);stroke-width:1.5;}
.tradeoff-chart .point-pareto{fill:none;stroke:var(--cyan,#55d0e3);stroke-width:1;opacity:.65;}
.tradeoff-chart .point-focus{fill:none;stroke:var(--ink,#fff);stroke-width:1;opacity:0;}
.tradeoff-chart .chart-point:focus-visible .point-focus{opacity:1;}
.tradeoff-chart .chart-point:hover .point-dot{r:6.5;}
.tradeoff-chart .chart-selected-label{fill:var(--ink,#edf5f9);font-size:11.5px;font-weight:550;}
.tradeoff-chart .chart-selected-box{fill:var(--panel,#172027);stroke:var(--cyan,#60bbce);stroke-width:.7;}
.tradeoff-chart .chart-tooltip{position:absolute;z-index:10;width:220px;max-width:calc(100% - 12px);padding:13px 14px;background:var(--tooltip-bg,#141f28);color:var(--tooltip-ink,#eef8ff);border:1px solid var(--line,#3a4f5c);box-shadow:0 10px 32px #0003;border-radius:9px;font-size:12px;pointer-events:none;}
.tradeoff-chart .chart-tooltip[hidden]{display:none;}
.tradeoff-chart .chart-tooltip strong{font-size:13px;display:block;margin-bottom:8px;overflow-wrap:anywhere;}
.tradeoff-chart .chart-tooltip dl{display:grid;grid-template-columns:1fr auto;gap:5px 12px;margin:0;}
.tradeoff-chart .chart-tooltip dt{opacity:.7;}.tradeoff-chart .chart-tooltip dd{margin:0;font-variant-numeric:tabular-nums;}
.tradeoff-chart .chart-tooltip p{margin:9px 0 0;font-size:10px;line-height:1.5;opacity:.75;}
.tradeoff-chart .chart-empty{fill:var(--muted,#a0aab3);font-size:12px;}
.tradeoff-chart .chart-3d-note{fill:var(--muted,#9baab2);font-size:10px;}
@media(prefers-reduced-motion:reduce){.tradeoff-chart .chart-point,.tradeoff-chart .point-dot{transition:none!important;}}
html[data-motion="off"] .tradeoff-chart .chart-point,html[data-motion="off"] .tradeoff-chart .point-dot{transition:none!important;}
`;

function scaleDomain(values, limit, { quality = false } = {}) {
  const all = [...values.filter(finite), ...(finite(limit) ? [limit] : [])];
  if (quality) {
    const min = Math.max(0, Math.floor((Math.min(80, ...all) - 8) / 10) * 10);
    const step = 100 - min <= 40 ? 5 : 20;
    const ticks = [];
    for (let value = min; value <= 100; value += step) ticks.push(value);
    if (ticks.at(-1) !== 100) ticks.push(100);
    return { min, max: 100, ticks };
  }
  let raw = Math.max(1, ...all);
  const padded = raw * 1.08;
  if (finite(padded)) raw = padded;
  const rough = raw / 5;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const relative = rough / unit;
  const step = (relative <= 1 ? 1 : relative <= 2 ? 2 : relative <= 2.5 ? 2.5 : relative <= 5 ? 5 : 10) * unit;
  const rounded = Math.ceil(raw / step) * step;
  const max = finite(rounded) ? rounded : raw;
  const ticks = [];
  for (let i = 0; i <= 8 && i * step <= max + step * 1e-8; i++) ticks.push(i * step);
  return { min: 0, max, ticks };
}

const MODES = {
  'cost-quality': { x: row => row.monthlyCost, y: row => qualityValue(row), xLabel: 'Monthly cost', yLabel: 'Quality', xLimit: 'budget', yLimit: 'minQuality', quality: true, moneyX: true },
  'latency-quality': { x: row => row.estimatedLatency, y: row => qualityValue(row), xLabel: 'Response time (s)', yLabel: 'Quality', xLimit: 'maxLatency', yLimit: 'minQuality', quality: true },
  'cost-latency': { x: row => row.monthlyCost, y: row => row.estimatedLatency, xLabel: 'Monthly cost', yLabel: 'Response time (s)', xLimit: 'budget', yLimit: 'maxLatency', quality: false, moneyX: true }
};

export class TradeoffChart {
  constructor(container, { onSelect = () => {}, onBrush = () => {} } = {}) {
    this.container = container;
    this.onSelect = onSelect;
    this.onBrush = onBrush;
    this.brushMode = false;
    this.brush = null;
    this.brushedIds = new Set();
    this.allPositions = [];
    this.focusId = null;
    this.state = { evaluatedModels: [], paretoFrontier: [], constraints: {}, selectedId: null, mode: 'cost-quality' };
    this.points = new Map();
    this.yaw = -.58;
    this.pitch = .34;
    this.rotation = null;
    this.frame = null;
    this.destroyed = false;
    if (!document.getElementById('constraint-chart-styles')) {
      const style = document.createElement('style');
      style.id = 'constraint-chart-styles'; style.textContent = STYLES; document.head.append(style);
    }
    container.classList.add('tradeoff-chart');
    this.svg = svgNode('svg', { class: 'chart-svg', role: 'group', 'aria-label': 'Interactive model tradeoff chart', tabindex: '0' });
    this.background = svgNode('g');
    this.pointLayer = svgNode('g');
    this.labels = svgNode('g', { 'pointer-events': 'none' });
    this.svg.append(this.background, this.pointLayer, this.labels);
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'chart-tooltip'; this.tooltip.hidden = true;
    this.tooltip.setAttribute('role', 'status');
    this.tools=document.createElement('div');this.tools.className='chart-tools';
    this.summary=document.createElement('span');this.summary.className='chart-summary';
    this.live=document.createElement('div');this.live.className='chart-live';this.live.setAttribute('aria-live','polite');
    this.live.setAttribute('role','status');
    container.replaceChildren(this.tools, this.svg, this.tooltip, this.live);
    this.renderTools();
    this.observer = new ResizeObserver(() => this.schedule());
    this.observer.observe(container);
    this.themeObserver = new MutationObserver(() => this.schedule());
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.svg.addEventListener('pointerdown', event => this.startDrag(event));
    this.svg.addEventListener('pointermove', event => this.drag(event));
    this.svg.addEventListener('pointerup', event => this.endDrag(event));
    this.svg.addEventListener('pointercancel', event => this.endDrag(event));
    this.svg.addEventListener('keydown', event => this.key(event));
    this.svg.addEventListener('pointerleave', () => this.hideTooltip());
  }

  update(state) {
    const oldMode=this.state.mode;
    const rowsChanged=state.evaluatedModels&&state.evaluatedModels!==this.state.evaluatedModels;
    this.state = { ...this.state, ...state };
    if(oldMode!==this.state.mode||rowsChanged){this.clearBrush(false);this.brushMode=false;this.renderTools();}
    if (!MODES[this.state.mode] && this.state.mode !== '3d') this.state.mode = 'cost-quality';
    this.container.classList.toggle('is-3d', this.state.mode === '3d');
    this.hideTooltip();
    this.schedule();
  }

  schedule() {
    if (this.destroyed || this.frame !== null) return;
    this.frame = requestAnimationFrame(() => { this.frame = null; this.render(); });
  }

  render() {
    if (this.destroyed || !this.container.isConnected) return;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width) return;
    this.width = Math.max(240, rect.width);
    const toolsHeight = Math.max(32, this.tools.getBoundingClientRect?.().height || 32);
    this.container.style.setProperty('--chart-tools-height', `${toolsHeight}px`);
    this.height = Math.max(200, (rect.height || 280)-toolsHeight);
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    this.svg.setAttribute('aria-label', this.state.mode === '3d'
      ? 'Three-dimensional cost, quality and response time. Drag or use arrow keys to rotate. R resets. Page Up and Page Down move among models, including overlapping points; Enter selects. The Previous model and Next model buttons also select a model.'
      : `${MODES[this.state.mode].xLabel} against ${MODES[this.state.mode].yLabel}. Arrow keys move spatially; Page Up and Page Down traverse all plotted points, including overlaps; Enter selects. Select area enables rectangle brushing. The candidates table provides all values and filters.`);
    this.background.replaceChildren(); this.labels.replaceChildren();
    this.state.mode === '3d' ? this.draw3D() : this.draw2D();
  }

  draw2D() {
    const config = MODES[this.state.mode];
    const rows = this.state.evaluatedModels.filter(row => finite(config.x(row)) && config.x(row) >= 0 && finite(config.y(row)) && config.y(row) >= 0 && (!config.quality || config.y(row) <= 100&&compatibleMetric(row,this.state.constraints)));
    const box = { left: 49, top: 23, right: this.width - 22, bottom: this.height - 47 };
    if (this.width < 370) { box.left = 42; box.right = this.width - 12; }
    const qualityIntervals=rows.flatMap(r=>{const i=qualityInterval(r,this.state.constraints);return i?[i.low,i.high]:[];});
    const responseIntervals = rows.flatMap(row => { const ci=responseInterval(row); return ci ? [ci.low,ci.high] : []; });
    const xDomain = scaleDomain([...rows.map(config.x), ...(this.state.mode==='latency-quality'?responseIntervals:[])], this.state.constraints[config.xLimit]);
    const yDomain = scaleDomain([...rows.map(config.y),...(config.quality?qualityIntervals:responseIntervals)], this.state.constraints[config.yLimit], { quality: config.quality });
    const x = value => box.left + (value - xDomain.min) / (xDomain.max - xDomain.min) * (box.right - box.left);
    const y = value => box.bottom - (value - yDomain.min) / (yDomain.max - yDomain.min) * (box.bottom - box.top);
    const xLimit = this.state.constraints[config.xLimit];
    const yLimit = this.state.constraints[config.yLimit];
    if (finite(xLimit) && finite(yLimit)) {
      const xEdge = clamp(x(xLimit), box.left, box.right);
      const yEdge = clamp(y(yLimit), box.top, box.bottom);
      const acceptable = svgNode('rect', {
        x: box.left, y: config.quality ? box.top : yEdge,
        width: Math.max(0, xEdge - box.left),
        height: config.quality ? yEdge - box.top : box.bottom - yEdge,
        fill: 'var(--cyan,#43c9df)', opacity: '.065'
      });
      acceptable.append(svgNode('title', {}, 'Within the two limits shown. Other constraints still apply.'));
      this.background.append(acceptable);
    }
    const xTicks = this.width < 430 ? xDomain.ticks.filter((_, index) => index % 2 === 0) : xDomain.ticks;
    for (const value of xTicks) {
      const px = x(value);
      this.background.append(svgNode('line', { x1: px, y1: box.top, x2: px, y2: box.bottom, class: 'chart-grid' }));
      this.background.append(textNode((config.moneyX ? '$' : '') + formatNumber(value), px, box.bottom + 18, { class: 'chart-tick', 'text-anchor': 'middle' }));
    }
    for (const value of yDomain.ticks) {
      const py = y(value);
      this.background.append(svgNode('line', { x1: box.left, y1: py, x2: box.right, y2: py, class: 'chart-grid' }));
      this.background.append(textNode(formatNumber(value), box.left - 8, py + 3.5, { class: 'chart-tick', 'text-anchor': 'end' }));
    }
    this.background.append(svgNode('path', { d: `M ${box.left} ${box.top} V ${box.bottom} H ${box.right}`, fill: 'none', class: 'chart-axis' }));
    this.background.append(textNode(config.xLabel, (box.left + box.right) / 2, this.height - 8, { class: 'chart-axis-label', 'text-anchor': 'middle' }));
    this.background.append(textNode(config.quality&&this.state.constraints.qualityScale ? (this.state.constraints.qualityDimension||'metric').replaceAll('_',' ')+' (named scale)' : config.yLabel, 12, (box.top + box.bottom) / 2, { class: 'chart-axis-label', 'text-anchor': 'middle', transform: `rotate(-90 12 ${(box.top + box.bottom) / 2})` }));
    if (finite(xLimit)) {
      const px = clamp(x(xLimit), box.left, box.right);
      this.background.append(svgNode('line', { x1: px, y1: box.top, x2: px, y2: box.bottom, class: 'chart-boundary', 'data-limit': config.xLimit, 'data-value': xLimit }));
      const label = config.xLimit === 'budget' ? `Budget ${money(xLimit)}` : `Limit ${formatNumber(xLimit)}s`;
      const anchor = px - box.left < 88 ? 'start' : 'end';
      this.background.append(textNode(label, clamp(px,box.left,box.right), box.top - 9, { class: 'chart-tick', 'text-anchor': anchor }));
    }
    if (finite(yLimit) && yLimit >= yDomain.min && yLimit <= yDomain.max) {
      this.background.append(svgNode('line', { x1: box.left, y1: y(yLimit), x2: box.right, y2: y(yLimit), class: 'chart-boundary', 'data-limit': config.yLimit, 'data-value': yLimit }));
    }
    const positions = rows.map(row => ({ row, x: x(config.x(row)), y: y(config.y(row)), depth: 0 }));
    this.plotBox=box;this.plotScales={x,y,config};
    this.drawPoints(positions, box);
    if(this.brush)this.drawBrush();
    if (!rows.length) this.empty(this.state.evaluatedModels.length?'Selected axes need comparable evidence.':'Add estimates to see models on this chart.', box);
    const omitted = this.state.evaluatedModels.length - rows.length;
    if (rows.length && omitted) this.labels.append(textNode(`${omitted} missing or incompatible axes · not plotted`, box.left + 4, box.top + 13, { class: 'chart-tick' }));
  }

  project(point, scale, center) {
    const [px, py, pz] = point;
    const x = px * Math.cos(this.yaw) + pz * Math.sin(this.yaw);
    const z = -px * Math.sin(this.yaw) + pz * Math.cos(this.yaw);
    const y = py * Math.cos(this.pitch) - z * Math.sin(this.pitch);
    const depth = py * Math.sin(this.pitch) + z * Math.cos(this.pitch);
    return { x: center.x + x * scale, y: center.y - y * scale, depth };
  }

  draw3D() {
    const rows = this.state.evaluatedModels.filter(row => finite(row.monthlyCost) && row.monthlyCost >= 0 && finite(row.estimatedLatency) && row.estimatedLatency >= 0 && finite(qualityValue(row)) && qualityValue(row) >= 0 && qualityValue(row) <= 100&&compatibleMetric(row,this.state.constraints));
    const costDomain = scaleDomain(rows.map(row => row.monthlyCost), this.state.constraints.budget);
    const latencyDomain = scaleDomain(rows.map(row => row.estimatedLatency), this.state.constraints.maxLatency);
    const size = Math.min(this.width * .56, this.height * .62);
    const center = { x: this.width / 2, y: this.height / 2 - 2 };
    const project = point => this.project(point, size, center);
    const origin = [-.5, -.5, -.5];
    const line = (from, to, cls = 'chart-grid') => {
      const a = project(from), b = project(to);
      this.background.append(svgNode('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: cls }));
    };
    for (let i = 0; i <= 4; i++) {
      const v = -.5 + i / 4;
      line([v, -.5, -.5], [v, -.5, .5]);
      line([-.5, -.5, v], [.5, -.5, v]);
      line([-.5, v, -.5], [-.5, v, .5]);
    }
    line(origin, [.5, -.5, -.5], 'chart-axis');
    line(origin, [-.5, .5, -.5], 'chart-axis');
    line(origin, [-.5, -.5, .5], 'chart-axis');
    line([-.5, .5, -.5], [.5, .5, -.5]);
    line([.5, .5, -.5], [.5, -.5, -.5]);
    const endpoints = [
      { point: [.67, -.5, -.5], label: `Cost · $0–${formatNumber(costDomain.max)}` },
      { point: [-.5, .66, -.5], label: 'Quality · 0–100' },
      { point: [-.5, -.5, .7], label: `Response · 0–${formatNumber(latencyDomain.max)}s` }
    ];
    for (const endpoint of endpoints) {
      const p = project(endpoint.point);
      this.labels.append(textNode(endpoint.label, clamp(p.x, 80, this.width - 80), clamp(p.y, 17, this.height - 40), { class: 'chart-axis-label', 'text-anchor': 'middle' }));
    }
    this.labels.append(textNode('Drag or use arrow keys to rotate · R resets', this.width / 2, this.height - 9, { class: 'chart-3d-note', 'text-anchor': 'middle' }));
    this.labels.append(textNode('Three objectives · rings mark Pareto options', this.width / 2, 13, { class: 'chart-3d-note', 'text-anchor': 'middle' }));
    const positions = rows.map(row => ({
      row, ...project([row.monthlyCost / costDomain.max - .5, qualityValue(row) / 100 - .5, row.estimatedLatency / latencyDomain.max - .5])
    })).sort((a, b) => a.depth - b.depth);
    this.plot3D={project,costDomain,latencyDomain};
    this.drawPoints(positions, { left: 10, right: this.width - 10, top: 22, bottom: this.height - 40 });
    if (!rows.length) this.empty('Add cost, quality and latency estimates to explore 3D.', { left: 0, right: this.width, top: 0, bottom: this.height });
  }

  drawPoints(allPositions, box) {
    this.allPositions=allPositions;
    const positions=this.plottedSubset(allPositions);
    this.renderedPositions=positions;
    this.summary.textContent=allPositions.length>positions.length?`${positions.length} / ${allPositions.length} plotted · full table below`:`${positions.length} plotted` ;
    const qualityAxis=this.state.mode==='3d'||MODES[this.state.mode]?.quality;const intervalCount=qualityAxis?positions.filter(p=>qualityInterval(p.row,this.state.constraints)).length:positions.filter(p=>responseInterval(p.row)).length;const provisionalCount=positions.filter(p=>!p.row.qualified&&candidateReadiness(p.row,this.state.constraints).status==='pending').length;
    if(intervalCount)this.summary.textContent+=` · ${intervalCount} with intervals`;else if(positions.length&&positions.some(p=>!p.row.model.demo))this.summary.textContent+=' · intervals not supplied';if(provisionalCount)this.summary.textContent+=` · ${provisionalCount} awaiting verification`;
    this.summary.title=allPositions.length>positions.length?'Deterministic overview sample; the selected candidate and a representative Pareto sample are retained. Brush queries all valid candidates. Use the table for every model.':'All candidates with known, comparable axes are plotted. Hollow points await verification; red points fail a known limit. Whiskers show only supported metric intervals; missing bounds are not estimated.';
    const ids = new Set(positions.map(point => point.row.model.id));
    if(this.focusId&&!ids.has(this.focusId))this.focusId=null;
    for (const [id, node] of this.points) if (!ids.has(id)) { node.remove(); this.points.delete(id); }
    const pareto = new Set(this.state.paretoFrontier.map(row => row.model.id));
    for (const position of positions) {
      const { row, x, y } = position;
      const id = row.model.id;
      let node = this.points.get(id);
      if (!node) {
        node = svgNode('g', { tabindex: '-1', role: 'button' });
        node.append(svgNode('title'));
        node.append(svgNode('circle', { r: 14, fill: 'transparent' }),
          svgNode('circle', { r: 9, class: 'point-pareto' }),
          svgNode('circle', { r: 4.7, class: 'point-dot' }),
          svgNode('circle', { r: 12, class: 'point-focus' }));
        node.addEventListener('click', event => {
          event.stopPropagation();
          if (this.dragMoved) return;
          this.onSelect(id);
        });
        node.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.onSelect(id); }
          if (event.key === 'Escape') this.hideTooltip();
          if(['PageUp','PageDown'].includes(event.key)||(this.state.mode!=='3d'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))){event.stopPropagation();this.moveFocus(event,id);}
        });
        node.addEventListener('pointerenter', event => this.showTooltip(node.row, event, node.position));
        node.addEventListener('pointermove', event => { if (!this.rotation) this.showTooltip(node.row, event, node.position); });
        node.addEventListener('pointerleave', () => this.hideTooltip());
        node.addEventListener('focus', () => {this.focusId=id;this.showTooltip(node.row, null, node.position);});
        node.addEventListener('blur', () => this.hideTooltip());
        this.points.set(id, node); this.pointLayer.append(node);
      }
      node.row = row; node.position = position;
      const isSelected = id === this.state.selectedId;
      node.setAttribute('class', `chart-point ${row.qualified ? 'is-qualified' : candidateReadiness(row,this.state.constraints).status==='outside'||candidateReadiness(row,this.state.constraints).status==='reported_gap'?'is-rejected':'is-unknown'}${isSelected ? ' is-selected' : ''}${this.brushedIds.size&&!this.brushedIds.has(id)?' is-dimmed':''}`);
      node.setAttribute('tabindex',id===(this.focusId||this.state.selectedId||positions[0]?.row.model.id)?'0':'-1');
      node.setAttribute('aria-label', `${row.model.name}${row.model.demo ? ' (fictional demo)' : ''}, ${money(row.monthlyCost)} per month, quality ${formatNumber(qualityValue(row))}, response ${formatNumber(row.estimatedLatency)} seconds${pareto.has(id) ? ', Pareto option' : ''}. ${constraintIssues(row).join('. ')}${qualityInterval(row,this.state.constraints)?'. Supplied metric interval '+formatNumber(qualityInterval(row,this.state.constraints).low)+' to '+formatNumber(qualityInterval(row,this.state.constraints).high):''}`);
      node.querySelector('title').textContent = `${row.model.name}: ${constraintIssues(row).join(' · ') || 'Meets all limits'}`;
      node.setAttribute('aria-pressed', String(isSelected));
      node.style.transform = `translate(${x}px,${y}px)`;
      node.querySelector('.point-pareto').style.display = pareto.has(id) ? '' : 'none';
      this.pointLayer.append(node);
      const evidence=row.qualityEvidence||row.model.quality_evidence||{},qi=qualityInterval(row,this.state.constraints);
      if(qi&&qualityAxis){
        let d=null,underlay=null;
        if(this.state.mode==='3d'&&this.plot3D){const {project,costDomain,latencyDomain}=this.plot3D,point=v=>project([row.monthlyCost/costDomain.max-.5,v/100-.5,row.estimatedLatency/latencyDomain.max-.5]);const lo=point(qi.low),hi=point(qi.high);d=`M${lo.x} ${lo.y}L${hi.x} ${hi.y} M${lo.x-4} ${lo.y}H${lo.x+4} M${hi.x-4} ${hi.y}H${hi.x+4}`;underlay=`M${lo.x} ${lo.y}L${hi.x} ${hi.y}`;}
        else if(this.plotScales?.config.quality){const low=clamp(this.plotScales.y(qi.low),box.top,box.bottom),high=clamp(this.plotScales.y(qi.high),box.top,box.bottom);d=`M${x} ${high}V${low} M${x-5} ${high}H${x+5} M${x-5} ${low}H${x+5}`;underlay=`M${x} ${high}V${low}`;}
        if(d){this.background.append(svgNode('path',{d:underlay,class:'chart-ci-underlay', 'data-model-id':id}));const line=svgNode('path',{d,class:'chart-ci chart-quality-ci','data-model-id':id,'data-low':qi.low,'data-high':qi.high});line.append(svgNode('title',{},`${formatNumber(qi.level*100)}% ${evidence.metric||evidence.scale||'metric'} interval ${formatNumber(qi.low)}–${formatNumber(qi.high)}; n=${qi.n}; ${qi.method}. Published evidence does not verify this serving endpoint.`));this.background.append(line);}
      }
      const responseCI=responseInterval(row);
      if(responseCI && ['latency-quality','cost-latency'].includes(this.state.mode)){
        const horizontal=this.state.mode==='latency-quality';
        const scale=horizontal?this.plotScales.x:this.plotScales.y;
        const low=clamp(scale(responseCI.low),horizontal?box.left:box.top,horizontal?box.right:box.bottom);
        const high=clamp(scale(responseCI.high),horizontal?box.left:box.top,horizontal?box.right:box.bottom);
        const d=horizontal?`M${low} ${y}H${high} M${low} ${y-3}V${y+3} M${high} ${y-3}V${y+3}`:`M${x} ${low}V${high} M${x-3} ${low}H${x+3} M${x-3} ${high}H${x+3}`;
        const line=svgNode('path',{d,class:'chart-ci chart-response-ci'});
        line.append(svgNode('title',{},`${formatNumber(responseCI.confidence*100)}% response-statistic interval ${formatNumber(responseCI.low)}–${formatNumber(responseCI.high)}s; n=${responseCI.n}; ${responseCI.method}. Not a future-response prediction range or an SLA.`));
        this.background.append(line);
      }
      if (isSelected) {
        const label = (row.model.name || id) + (row.model.demo ? ' · demo' : '');
        const name = label.length > 24 ? label.slice(0, 22) + '…' : label;
        const width = Math.min(180, name.length * 6.7 + 18);
        const lx = clamp(x - width / 2, box.left + 2, Math.max(box.left + 2, box.right - width - 2));
        const ly = y - 39 < box.top ? y + 13 : y - 37;
        this.labels.append(svgNode('rect', { x: lx, y: ly, width, height: 24, rx: 4, class: 'chart-selected-box' }));
        this.labels.append(textNode(name, lx + width / 2, ly + 16, { class: 'chart-selected-label', 'text-anchor': 'middle' }));
      }
    }
    const selected = this.points.get(this.state.selectedId);
    if (selected) this.pointLayer.append(selected);
  }

  empty(message, box) {
    const words = this.width < 400 ? message.replace(' estimates ', ' estimates\n').replace(' and latency ', ' and latency\n').split('\n') : [message];
    words.forEach((line, index) => this.labels.append(textNode(line, (box.left + box.right) / 2, (box.top + box.bottom) / 2 + index * 18, { class: 'chart-empty', 'text-anchor': 'middle' })));
  }

  showTooltip(row, event, position) {
    if (this.rotation || !row) return;
    this.tooltip.replaceChildren();
    const name = document.createElement('strong'); name.textContent = (row.model.name || row.model.id) + (row.model.demo ? ' · DEMO' : '');
    const list = document.createElement('dl');
    const entries = [['Monthly cost', money(row.monthlyCost)], [row.estimateBasis==='confidence_bounds'?'Quality lower bound':'Quality', finite(qualityValue(row)) ? formatNumber(qualityValue(row)) + ' '+(row.qualityEvidence?.unit||'points') : 'Unknown'], [row.estimateBasis==='confidence_bounds'?'Response upper bound':(row.latencyDistribution?.statistic||'Response').toUpperCase(), finite(row.estimatedLatency) ? formatNumber(row.estimatedLatency) + 's' : 'Unknown']];
    for (const [key, value] of entries) { const term = document.createElement('dt'), detail = document.createElement('dd'); term.textContent = key; detail.textContent = value; list.append(term, detail); }
    const note = document.createElement('p');
    note.textContent = (row.model.demo ? 'Fictional demo. ' : '') + (row.qualified ? 'Meets all configured constraints.' : row.unknownFields?.length ? 'Incomplete evidence.' : 'Outside limits.');
    this.tooltip.append(name);
    const issues = constraintIssues(row);
    if (issues.length) { const failures = document.createElement('ul'); failures.className='chart-violations'; for (const issue of issues) { const item=document.createElement('li'); item.textContent=issue; failures.append(item); } this.tooltip.append(failures); }
    const e=row.qualityEvidence||row.model.quality_evidence||{};
    const qi=qualityInterval(row,this.state.constraints);if(qi){const ci=document.createElement('p');ci.textContent=`Supplied quality interval: ${formatNumber(qi.low)}–${formatNumber(qi.high)} · ${formatNumber(qi.level*100)}% · n=${qi.n}. ${e.metric||e.scale||'Metric unspecified'} · ${qi.method}`;this.tooltip.append(ci);}else if(!row.model.demo&&finite(qualityValue(row))){const ci=document.createElement('p');ci.textContent='No applicable confidence interval supplied. No band inferred.';this.tooltip.append(ci);}
    const readiness=candidateReadiness(row,this.state.constraints);const scoreBounds=scoreInterval(row,this.state.constraints,this.state.weights||{quality:.4,cost:.3,latency:.3});if(scoreBounds.lower!==null||readiness.interval){const ci=document.createElement('p');ci.textContent=scoreBounds.lower!==null?`Conditional weighted fit range: ${formatNumber(scoreBounds.lower*100)}–${formatNumber(scoreBounds.upper*100)}/100; not a joint confidence interval.`:`Provisional discovery fit range: ${formatNumber(readiness.interval.low*100)}–${formatNumber(readiness.interval.high*100)}/100; latency excluded, not a production score.`;this.tooltip.append(ci);}
    const responseCI=responseInterval(row);if(responseCI){const ci=document.createElement('p');ci.textContent=`${formatNumber(responseCI.confidence*100)}% response-statistic interval: ${formatNumber(responseCI.low)}–${formatNumber(responseCI.high)}s · n=${responseCI.n}. ${responseCI.method}. Not a predicted range for individual requests.`;this.tooltip.append(ci);}
    if(row.latencyDistribution?.summary){const evidence=document.createElement('p'),m=row.latencyDistribution.summary;evidence.textContent=`${m.n} successful / ${m.attempts} attempts · observed ${m.date}. ${m.tailSampleWarning||'Empirical samples; not an SLA.'}`;this.tooltip.append(evidence);}this.tooltip.append(list, note);
    this.tooltip.hidden = false;
    const bounds = this.container.getBoundingClientRect();
    const x = event ? event.clientX - bounds.left : position.x;
    const y = event ? event.clientY - bounds.top : position.y;
    const tw = this.tooltip.offsetWidth, th = this.tooltip.offsetHeight;
    const left = x + tw + 16 <= bounds.width ? x + 14 : x - tw - 14;
    const top = y - th - 12 > 4 ? y - th - 12 : y + 14;
    this.tooltip.style.left = clamp(left, 4, Math.max(4, bounds.width - tw - 4)) + 'px';
    this.tooltip.style.top = clamp(top, 4, Math.max(4, bounds.height - Math.min(th, bounds.height) - 4)) + 'px';
  }

  hideTooltip() { this.tooltip.hidden = true; }

  startDrag(event) {
    if(this.state.mode!=='3d'&&this.brushMode&&event.button===0){
      const p=this.pointerPosition(event);this.brush={start:p,end:p};this.dragMoved=false;this.svg.setPointerCapture(event.pointerId);this.hideTooltip();this.schedule();return;
    }
    if (this.state.mode !== '3d' || event.button !== 0 || event.target.closest('.chart-point')) return;
    this.rotation = { x: event.clientX, y: event.clientY, yaw: this.yaw, pitch: this.pitch };
    this.dragMoved = false;
    this.svg.setPointerCapture(event.pointerId);
    this.container.classList.add('is-dragging'); this.hideTooltip();
  }

  drag(event) {
    if(this.brush&&this.svg.hasPointerCapture?.(event.pointerId)){this.brush.end=this.pointerPosition(event);this.dragMoved=true;this.schedule();return;}
    if (!this.rotation) return;
    const dx = event.clientX - this.rotation.x, dy = event.clientY - this.rotation.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) this.dragMoved = true;
    this.yaw = this.rotation.yaw + dx * .009;
    this.pitch = clamp(this.rotation.pitch + dy * .007, -1.1, 1.1);
    this.schedule();
  }

  endDrag(event) {
    if(this.brush&&this.svg.hasPointerCapture?.(event.pointerId)){
      this.svg.releasePointerCapture(event.pointerId);const {start,end}=this.brush;
      this.brushedIds=new Set(this.allPositions.filter(p=>p.x>=Math.min(start.x,end.x)&&p.x<=Math.max(start.x,end.x)&&p.y>=Math.min(start.y,end.y)&&p.y<=Math.max(start.y,end.y)).map(p=>p.row.model.id));
      this.live.textContent=`${this.brushedIds.size} candidates selected in area. Selection does not change hard limits or ranking.`;
      const ids=[...this.brushedIds];this.onBrush(ids,{active:true});this.container.dispatchEvent(new CustomEvent('constraint:chartbrush',{detail:{ids,active:true},bubbles:true}));this.renderTools();this.schedule();return;
    }
    if (!this.rotation) return;
    this.rotation = null;
    if (this.svg.hasPointerCapture(event.pointerId)) this.svg.releasePointerCapture(event.pointerId);
    this.container.classList.remove('is-dragging');
    setTimeout(() => { this.dragMoved = false; }, 0);
  }

  key(event) {
    if(event.key==='Escape'){this.clearBrush();return;}
    if(['PageUp','PageDown'].includes(event.key)){this.moveFocus(event,this.focusId||this.state.selectedId);return;}
    if(this.state.mode!=='3d'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)){this.moveFocus(event,this.focusId||this.state.selectedId);return;}
    if (this.state.mode !== '3d' || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'r', 'R'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') this.yaw -= .12;
    if (event.key === 'ArrowRight') this.yaw += .12;
    if (event.key === 'ArrowUp') this.pitch = clamp(this.pitch - .1, -1.1, 1.1);
    if (event.key === 'ArrowDown') this.pitch = clamp(this.pitch + .1, -1.1, 1.1);
    if (event.key.toLowerCase() === 'r') { this.yaw = -.58; this.pitch = .34; }
    this.schedule();
  }

  renderTools(){
    this.tools.replaceChildren();
    const button=(text,label,action)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',action);this.tools.append(b);return b;};
    if(this.state.mode==='3d'){
      for(const [text,key,label] of [['←','ArrowLeft','Rotate 3D view left'],['→','ArrowRight','Rotate 3D view right'],['↑','ArrowUp','Rotate 3D view up'],['↓','ArrowDown','Rotate 3D view down'],['Reset','r','Reset 3D view']])button(text,label,()=>this.key({key,preventDefault(){}}));
    }else{
      const b=button('Select area','Toggle area selection; drag a rectangle to select models',()=>{this.brushMode=!this.brushMode;this.container.classList.toggle('is-brush',this.brushMode);this.renderTools();});b.setAttribute('aria-pressed',String(this.brushMode));
      if(this.brush||this.brushedIds.size)button('Clear','Clear area selection',()=>this.clearBrush());
    }
    button('‹','Select previous plotted model',()=>this.selectRelative(-1));
    button('›','Select next plotted model',()=>this.selectRelative(1));
    this.tools.append(this.summary);
  }
  selectRelative(direction){
    const points=this.renderedPositions||[];if(!points.length)return;
    const current=points.findIndex(p=>p.row.model.id===(this.state.selectedId||this.focusId));
    const next=current<0?(direction>0?0:points.length-1):(current+direction+points.length)%points.length;
    const row=points[next].row;this.focusId=row.model.id;
    for(const [id,node]of this.points)node.setAttribute('tabindex',id===this.focusId?'0':'-1');
    this.onSelect(row.model.id);this.live.textContent=`Selected ${row.model.name}. ${next+1} of ${points.length} plotted models. Inspect the recommendation panel or candidates table for full evidence.`;
  }
  pointerPosition(event){const rect=this.svg.getBoundingClientRect(),box=this.plotBox;return {x:clamp((event.clientX-rect.left)*this.width/rect.width,box.left,box.right),y:clamp((event.clientY-rect.top)*this.height/rect.height,box.top,box.bottom)};}
  drawBrush(){if(!this.brush)return;const {start,end}=this.brush;this.background.append(svgNode('rect',{x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),width:Math.abs(start.x-end.x),height:Math.abs(start.y-end.y),class:'chart-brush'}));}
  clearBrush(announce=true){this.brushMode=false;this.brush=null;this.brushedIds.clear();this.container.classList.remove('is-brush');if(announce){this.onBrush([],{active:false});this.container.dispatchEvent(new CustomEvent('constraint:chartbrush',{detail:{ids:[],active:false},bubbles:true}));this.live.textContent='Area selection cleared.';}this.renderTools();this.schedule();}
  plottedSubset(positions){
    if(positions.length<=MAX_PLOT_POINTS)return positions;
    const kept=new Map();const add=p=>{if(p)kept.set(p.row.model.id,p);};
    add(positions.find(p=>p.row.model.id===this.state.selectedId));add(positions.find(p=>p.row.model.id===this.focusId));
    const frontier=new Set(this.state.paretoFrontier.map(r=>r.model.id));const pareto=positions.filter(p=>frontier.has(p.row.model.id));
    const sample=(values,n)=>{if(!values.length)return;for(let i=0;i<n;i++)add(values[Math.min(values.length-1,Math.floor(i*values.length/n))]);};
    sample(pareto,Math.min(250,pareto.length));sample(positions,MAX_PLOT_POINTS-kept.size);
    for(const p of positions){if(kept.size>=MAX_PLOT_POINTS)break;add(p);}
    return positions.filter(p=>kept.has(p.row.model.id));
  }
  moveFocus(event,id){
    event.preventDefault();const points=this.renderedPositions||[];if(!points.length)return;
    const source=points.find(p=>p.row.model.id===id)||points[0];let target;
    if(event.key==='Home')target=points[0];else if(event.key==='End')target=points.at(-1);else if(['PageUp','PageDown'].includes(event.key)){
      const index=points.indexOf(source),direction=event.key==='PageUp'?-1:1;target=points[(index+direction+points.length)%points.length];
    }else{
      const horizontal=event.key==='ArrowLeft'||event.key==='ArrowRight',direction=['ArrowLeft','ArrowUp'].includes(event.key)?-1:1;
      const next=points.filter(p=>p!==source&&(horizontal?p.x-source.x:p.y-source.y)*direction>0).map(p=>({p,d:Math.hypot(p.x-source.x,p.y-source.y)+Math.abs(horizontal?p.y-source.y:p.x-source.x)*2})).sort((a,b)=>a.d-b.d);
      target=next[0]?.p||source;
    }
    this.focusId=target.row.model.id;for(const [key,node]of this.points)node.setAttribute('tabindex',key===this.focusId?'0':'-1');this.points.get(this.focusId)?.focus();
  }

  destroy() {
    this.destroyed = true;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.observer.disconnect(); this.themeObserver.disconnect();
    this.container.replaceChildren(); this.points.clear();
  }
}

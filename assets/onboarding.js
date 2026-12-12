/** Non-modal walkthrough. Visiting Playground may load the public catalog; the tour never runs inference or sends analytics. */
export const TOUR_KEY = 'constraint.onboarding.v11.3';

export function mountOnboarding({ navigate, openDialog, guestMode }) {
  const $ = id => document.getElementById(id);
  const dialog = $('tour-dialog');
  const spot = $('tour-spotlight');
  const card = $('tour-card');
  const steps = [
    { view: 'select', selector: '#example-starter', title: 'Start with a real workload scenario.', copy: 'Try 50,000 support messages per month. At 300 input and 100 output tokens per message, that is 15M input and 5M output tokens monthly. Use the example to populate your controls, or keep your current values and choose Next.', extra: 'The workload is illustrative, and the sample models are fictional. The tour does not change your inputs unless you choose the example.', action: '#apply-support-example', actionText: 'Use example' },
    { view: 'select', selector: '#demo-banner', title: 'Start with real models.', copy: 'Load public listings first. Quality and latency remain unknown until you add evidence. Fictional practice models are available only if you choose Load example models.', action: '#browse-real', actionText: 'Browse real models' },
    { view: 'select', selector: '#budget', title: 'Start with your hard limits.', copy: 'Enter your monthly budget, minimum quality, response limit, required context and open-weights preference. A model must satisfy the requirements before it can rank as a fit.', extra: 'Need definitions? Open “What should I enter?” above the fields.', action: '#budget' },
    { view: 'select', selector: '#workload-detail', title: 'Tell us your expected usage.', copy: 'Expand Monthly workload to set total input and output tokens, and the average length of one answer. These determine your estimated monthly cost and response time.', action: '#workload-detail summary' },
    { view: 'select', selector: '#run-analysis', title: 'Calculate the fit.', copy: 'Run analysis to filter, rank and visualize your candidates. Results also update as you change inputs. Ranking priorities change the order of eligible models, not your hard limits.', action: '#run-analysis' },
    { view: 'select', selector: '#chart-host', title: 'Explore the tradeoffs.', copy: 'Hover over or select a point for its readings. Switch between cost, quality, latency and the 3D view. Pareto rings identify qualified models that are not dominated across all three metrics.', extra: 'The shaded area shows only the plotted limits. Other requirements still apply.', action: '#chart-info' },
    { view: 'select', selector: '#recommendation-panel', title: 'See the recommended fit.', copy: 'The recommendation is the highest weighted fit among models with sufficient evidence that satisfy your hard limits. If none qualify, expand the rejected-model details below the candidate table to see the gaps.', extra: 'A demo recommendation is for practice only. It is not a real model recommendation.' },
    { view: 'select', selector: '#add-model', title: 'Add your own evidence.', copy: 'Add a model with its name, provider, token prices, quality score and speed. Edit existing models from their row menu. Leave unknown metrics blank and record where your measurements came from.', action: '#add-model' },
    { view: 'compare', selector: '#catalog-refresh', title: 'Find and compare real models.', copy: 'Load the public catalog, then search names or providers. Select up to six models. Catalog listings provide available specifications and prices; missing quality or speed evidence is not fabricated.', action: '#catalog-refresh', actionText: 'Load catalog' },
    { view: 'playground', selector: '#lab-prompt', title: 'Test real answers.', copy: 'Choose one real endpoint to test, or two to six to compare. Send a representative prompt, inspect actual answers and timing, and optionally use a judge to evaluate quality. Free endpoints may be busy or unavailable.', extra: guestMode ? 'Guest live trials depend on this deployment and show their limits before running. Private saves and live benchmark jobs require an account.' : 'Use non-sensitive prompts and remember that judge scores are subjective.', action: '#lab-prompt' },
    { view: 'evaluations', selector: '#eval-name', title: 'Create your own benchmark.', copy: 'Build a golden dataset of questions and expected answers. Run selected real models against the same cases, review the scores and use the evidence in your next model selection.', extra: 'Guests can version local datasets, import real outputs and review them. Private server saves and live benchmark jobs require an account.', action: '#eval-name' },
    { view: 'evaluations', selector: '#decision-local', title: 'Turn evidence into a decision.', copy: 'Build a deterministic shortlist, simulate a split between easy and hard tasks, or explore the workflow intelligence tools. These estimates are not proof of production accuracy. Export your results to share or review later.', action: '#decision-local' },
    { title: 'Ready to explore?', copy: 'Browse real model listings, add comparable evidence, or explicitly load fictional examples to practice. The Help button is always available to replay this walkthrough, understand the terminology and jump to any workspace.', extra: 'Start with the calculator. No paid inference is needed for the tour.' }
  ];
  let step = 0, target = null, revision = 0, lastFocused = null;
  const markSeen = () => { try { localStorage.setItem(TOUR_KEY, 'seen'); } catch {} $('welcome-tip').hidden=true; };
  const hasSeen = () => { try { return localStorage.getItem(TOUR_KEY) === 'seen'; } catch { return false; } };
  const clamp = (x, min, max) => Math.max(min, Math.min(x, Math.max(min, max)));
  const motion = () => document.documentElement.dataset.motion !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setPosition() {
    if (dialog.hidden) return;
    const width = document.documentElement.clientWidth, height = window.innerHeight;
    const pad = width < 600 ? 12 : 18;
    const cw = Math.min(410, width - pad * 2);
    card.style.width = `${cw}px`;
    card.style.maxHeight = `${width < 760 ? Math.floor(height * .43) : Math.min(height - pad * 2, 480)}px`;
    const ch = card.getBoundingClientRect().height;
    const r = target?.getBoundingClientRect();
    if (!r || !r.width || !r.height || r.bottom <= 0 || r.top >= height) {
      spot.hidden = true;
      dialog.classList.add('guide-tour-centered');
      card.style.left = `${Math.max(pad, width - cw - pad)}px`;
      card.style.top = `${Math.max(pad, height - ch - pad)}px`;
      return;
    }
    dialog.classList.remove('guide-tour-centered');
    const left = clamp(r.left - 6, 4, width - 4), top = clamp(r.top - 6, 4, height - 4);
    const right = clamp(r.right + 6, left, width - 4), bottom = clamp(r.bottom + 6, top, height - 4);
    spot.hidden = false;
    Object.assign(spot.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    let x, y;
    // Choose a non-overlapping placement; on narrow screens prefer above/below.
    if (width - right >= cw + pad * 2) { x = right + pad; y = cy - ch / 2; }
    else if (left >= cw + pad * 2) { x = left - cw - pad; y = cy - ch / 2; }
    else if (height - bottom >= ch + pad * 2) { x = cx - cw / 2; y = bottom + pad; }
    else if (top >= ch + pad * 2) { x = cx - cw / 2; y = top - ch - pad; }
    else { x = cx - cw / 2; y = cy > height / 2 ? pad : height - ch - pad; }
    card.style.left = `${clamp(x, pad, width - cw - pad)}px`;
    card.style.top = `${clamp(y, pad, height - ch - pad)}px`;
  }
  function showStep(index) {
    step = clamp(index, 0, steps.length - 1);
    const current = steps[step], stamp = ++revision;
    if (current.view) navigate(current.view);
    if (current.view === 'select' && current.selector && matchMedia('(max-width: 760px)').matches) {
      // The mobile layout collapses the constraint inputs by default.
      document.body.classList.remove('constraints-collapsed');
      $('constraints-toggle').setAttribute('aria-expanded', 'true'); $('constraints-toggle-text').textContent='Hide constraints';
    }
    target = current.selector ? document.querySelector(current.selector) : null;
    $('tour-step').textContent = step === 0 ? 'WELCOME / CONSTRAINT FIRST' : step === steps.length - 1 ? 'YOU ARE READY' : `STEP ${step} / ${steps.length - 2}`;
    $('tour-title').textContent = current.title;
    $('tour-copy').textContent = current.copy;
    $('tour-extra').textContent = current.extra || '';
    $('tour-extra').hidden = !current.extra;
    $('tour-back').hidden = step === 0;
    $('tour-try').hidden = !current.action;
    $('tour-try').textContent = current.actionText || 'Try this now';
    if (current.action === '#apply-support-example' && $('example-body').hidden) $('tour-try').textContent = 'Reapply example';
    $('tour-next').textContent = step === 0 ? 'Start tour →' : step === steps.length - 1 ? 'Finish tour ✓' : 'Next →';
    $('tour-progress').style.setProperty('--guide-progress', `${step / (steps.length - 1) * 100}%`);
    $('tour-skip').textContent = step === 0 ? 'Explore on my own ×' : 'Skip tour ×';
    if (target) target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    setPosition();
    requestAnimationFrame(() => { if (stamp === revision) setPosition(); });
    $('tour-next').focus({ preventScroll: true });
    if (motion()) card.animate?.([{ opacity: .6, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 170, easing: 'ease-out' });
  }
  function start() {
    if (!dialog.hidden) return;
    lastFocused = document.activeElement;
    dialog.hidden = false;
    showStep(0);
  }
  function finish({ toSelect = false, restoreFocus = true } = {}) {
    markSeen(); ++revision; target = null;
    dialog.hidden = true;
    if (toSelect) { navigate('select'); window.scrollTo({ top: 0, behavior: 'instant' }); }
    if (restoreFocus) (lastFocused?.isConnected && !lastFocused.closest('[hidden]') ? lastFocused : $('help-open'))?.focus({ preventScroll: true });
  }
  $('help-open').onclick = () => openDialog('help-dialog');
  $('tour-replay').onclick = () => { $('help-dialog').close(); start(); };
  document.querySelectorAll('[data-guide-view]').forEach(control => control.onclick = () => { $('help-dialog').close(); navigate(control.dataset.guideView); });
  $('tour-next').onclick = () => step === steps.length - 1 ? finish({ toSelect: true }) : showStep(step + 1);
  $('tour-back').onclick = () => showStep(step - 1);
  $('tour-skip').onclick = () => finish();
  $('tour-try').onclick = () => {
    const control = steps[step].action ? document.querySelector(steps[step].action) : null;
    if (steps[step].action === '#apply-support-example' && control) { control.click(); showStep(step + 1); return; }
    finish({ restoreFocus: false });
    if (!control) return;
    control.focus({ preventScroll: false });
    if (control.matches('button,summary')) control.click();
  };
  window.addEventListener('keydown', event => { if (!dialog.hidden && event.key === 'Escape' && !document.querySelector('dialog:modal')) { event.preventDefault(); finish(); } });
  window.addEventListener('resize', setPosition);
  window.addEventListener('scroll', setPosition, { passive: true, capture: true });
  // First-visit onboarding is opt-in and never blocks the calculator.
  $('welcome-tip').hidden=true; // Getting started is available in Help, never a recurring banner.
  $('welcome-tour').onclick=start; $('welcome-dismiss').onclick=markSeen;
}

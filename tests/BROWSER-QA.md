# V14 browser acceptance

## Current verification boundary

On December 12, 2026, the V14 native browser fixture was attempted with the installed `/usr/bin/chromium`. Its launcher exited with code 127 because `/usr/lib/chromium/chromium` is absent. No replacement download was attempted. V14 layout, focus behavior, animation, rendered overlap and browser input-to-paint performance are **not verified in this environment**. The DOM fixtures execute the actual application modules with explicit API fixtures; they do not render CSS or establish browser timing.

The separately inspected public V13 deployment is not evidence that this V14 build has been browser tested. `browser-engine-performance.json` deliberately contains no invented timing records.

## Run where Chromium is installed

Use an existing local Chromium/Chrome installation via `CHROMIUM_PATH`, or the Chromium already installed for Playwright in your development/CI environment. The fixtures use local modules and explicit mock API data. They do not make real inference calls.

```bash
python tests/browser_v12_offline.py
python tests/browser_v12_lab.py
python tests/benchmark-browser-engine.py tests/browser-engine-performance.json
```

The historical `v12` filenames are retained for compatibility; the first two scripts now load the current V14 source. Optionally set `UI_QA_OUTPUT` to a local folder to save the full-page mobile screenshot. Set `CHROMIUM_PATH` to the actual browser executable, not a launcher pointing to a missing binary. The worker benchmark reports observed compute/round-trip costs and main-thread scheduling; it does not promise universal sub-100 ms completion or render the full application.

Run module and API-fixture regressions separately:

```bash
npm test
npm run test:ui
```

## Short manual release check

1. Open the V14 app in a clean browser profile. Confirm the footer reports **Frontend 14.0 · API 14.0**. A different API release must show the mismatch. Start as a guest; Select and local Decisions must be usable.
2. Import two exact real model cards, or deliberately load the labeled fictional examples. Change the budget while typing. The chart, eligibility and recommendation must update together. Change **Decision standard** from exploration to strict: missing sources, dates, intervals or load evidence must block qualification with a specific explanation.
3. Enable a named safety requirement and adjust the evidence sample threshold. Apply the support workload. The quality requirement and review policy must remain. Capture a decision, open its locked snapshot, confirm controls are read-only, then unlock a copy.
4. Shortlist two fixed model IDs and save a small exact-match golden set. Choose **Validate shortlist**. Every model and the same dataset version/hash must be visible. Staging alone must make no inference request. In the guest actual-output editor, switch between models and confirm drafts remain; mark a case failed. The failed model must remain incomplete and cannot supply a quality score. Original measurement date is optional and must remain unknown when absent.
5. For a measured latency profile, compute a P95 interval. Confirm the model is unchanged until **Attach this interval** is clicked. After attachment, sample count, method, confidence, seed and repetitions are recorded while original source/date/samples stay unchanged. A locked snapshot must prevent attachment.
6. In Decisions, select a team you belong to. Evaluations and Operations must follow the same authorized team. Inspect service readiness and independent approval requirements. A missing quorum must prevent activation. Guest **Continue local decision work** must return to visible local records.
7. Inspect Select, Compare, Playground, Evaluations and Decisions at 1440 px and 390 px, in light and dark themes. Check overflow, popovers, visible loading states and tooltip placement. Tab through controls; use the chart's keyboard candidate controls and return focus after closing dialogs. Enable reduced motion and confirm that information is still available without animation.

A live provider smoke test is a separate explicit action with a configured key, model availability and an approved call budget. Passing offline fixtures does not prove live provider availability, cost completeness, organizational readiness or an SLA.

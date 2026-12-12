# V15 native browser acceptance

## What is verified

The supplied live app and GitHub main at `b00b8e868bd3d96dfd6a8f59c3572d6fdea0f252` were V14. [Its GitHub Actions run](https://github.com/SaiDevaHarshaR/constraint-first/actions/runs/48957270551) passed the full main-page Chromium fixture, but failed the lab guest-flow mobile check: document width 477px at viewport 390px. The worker timing stage was skipped. `verification/native-baseline.json` records the source, step outcomes and relevant log. This is not a V15 browser pass.

The build environment has a Chromium launcher with its target binary missing. A normal Playwright Chromium installation was attempted and returned HTTP403. No alternate proxy or bypass was attempted. **V15 native rendering, mobile layout, contrast, real focus and input-to-paint performance remain unverified here.** DOM fixtures execute real application modules but do not paint CSS.

V15 fixes specific shrink/wrap rules, including the 64-character decision hash in `#validation-origin`. It does not hide page overflow. The fixture now checks both Validate and Review tabs at 390px, including the same guest two-model imported-answer path that failed before, and captures offending element bounds and a screenshot when an assertion fails.

## Execute with a normal browser installation

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser_v12_offline.py
python tests/browser_v12_lab.py
python tests/benchmark-browser-engine.py tests/browser-engine-performance.json
```

The historical v12 filenames load current V15 source. Set `CHROMIUM_PATH` if using an existing actual browser executable. Set `UI_QA_OUTPUT` to an artifact directory to retain screenshots and overflow diagnostics. The packaged GitHub workflow installs Chromium normally and runs these gates after your manual commit. Its timing step runs even if a preceding UI assertion fails, so a layout defect does not hide performance evidence.

## Manual acceptance

1. Start as a guest in a clean profile. Confirm Frontend 15.0 / API 15.0 and empty-first behavior. The real catalog and public benchmark library must not require inference or manufacture missing speed.
2. Inspect a published run, its exact mapping, date, source and historical acknowledgment. Attach it and confirm only its coding scale changes. Export a decision and inspect retained source hashes.
3. Change hard limits, cache/batch/retries/QPS/concurrency and weights while typing. Chart, candidates, recommendation and assumptions summary must agree. Missing rates/evidence must show actionable blockers.
4. Stage two exact candidates and a selected saved set. Check Dataset/Validate/Review tabs, keyboard arrows/Home/End, preserved per-model answer drafts, explicit incomplete/failed cases, original measurement dates and zero calls until Run.
5. Attach a measured response interval explicitly. Check it appears only under its recorded scope. Use PageUp/PageDown and previous/next chart buttons to select coincident points in both 2D and 3D.
6. Check Select/Compare/Playground/Evaluations/Decisions, benchmark dialog, validation long IDs, and monitoring forms at 1440px and 390px, in dark/light and reduced-motion modes. Test keyboard focus return, tooltip placement and a screen reader independently.
7. In an authenticated team, exercise ownership, independent reviews, scope switching and member revocation. Inspect a real submitted series, capture a baseline, evaluate alerts and inspect receipt/recovery state.

Offline fixtures do not establish hosted TLS/cookies, persistent-disk durability, representative workload evidence, current provider availability or an SLA. Those remain explicit checks on the chosen host.

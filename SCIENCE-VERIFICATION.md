# Verification — 15.1-science, 14 December 2026

Tests performed on the extracted V15 evidence-readiness source plus the changes in this package.

- `npm test`: 143 passed, zero failed (8 new tests).
- `PYTHONPATH=backend DAILY_CALL_LIMIT=1000 python -m pytest -q backend/test_*.py`: 164 passed, 3 subtests passed (includes opt-in storage guard).
- `npm run test:ui`: the 12 existing UI/DOM scripts passed; the additional science-cohort UI fixture passed separately after final wiring. These are DOM doubles, not rendered layout.
- `python tests/qa_static.py`: 216 unique static HTML IDs, labels, ARIA references, linked assets/imports, JS syntax, numeric defaults.
- Native Chromium (`CHROMIUM_PATH=/usr/bin/chromium`): `tests/browser_v12_offline.py` and `tests/browser_v12_lab.py` passed. Both use actual application styles, modules and native browser DOM, mocked API responses and offline module bundling. The main script tests native workers, scientific stress testing, decision lock/unlock, theme toggle and no horizontal overflow across five views at 390px. The lab script exercises local review and a simulated authenticated review/key flow. These are not live-host/browser-navigation, real identity-provider or real inference tests. Earlier fixture failures caused by an old version expectation and missing import in the lab bundler were corrected and rerun.
- Bundled LiveBench CSV Git blob `17c5d65a7e8a4a3994466becc571026d582caa18` and category definition Git blob `50b5672fe14023f5ba14efc1ce16e221e6573056` match publisher bytes. The generator recreates 196 records. No live endpoint measurements or benchmark case counts were invented.

## Performance

New scientific algorithm measured on synthetic same-protocol candidates, 5 samples after warmup, Node 22.16.0; compute only:

| Candidates | Core median ms | Core max ms | 128 weight scenarios median ms | Max ms |
|---:|---:|---:|---:|---:|
|466|5.98|6.99|25.09|37.42|
|1,000|6.94|9.71|31.77|43.96|
|5,000|38.67|51.19|169.52|198.50|

Stress runs in a module worker. These measurements exclude rendering, message cloning, networking and inference; five samples do not establish P95 or universal sub-100-ms performance. The old full V15 heavy diagnostic/portfolio performance suite was not completed again in this session. Earlier reports in `verification/` refer to V15; use the new files prefixed `science-` for this patch. No deployment or paid calls performed.

## Outstanding acceptance

See `GROK-AUDIT.md`. Most endpoints still require real workload quality/timing evidence. Production identity, durable infrastructure, external telemetry, compliance and independent accessibility/security review remain open. The application and its tests do not certify these requirements.

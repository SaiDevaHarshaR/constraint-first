# V15.5 — verification

## Passed in this environment

- 160 JavaScript unit tests (`npm test`).
- 18 targeted backend tests (`python -m unittest test_catalog_benchmarks test_public_evidence` from backend/). The full backend suite was not run in this revision; the Python change is build metadata. Existing SQLite connection ResourceWarnings appeared during the targeted run.
- All 15 UI/DOM scripts passed in groups: root/state/workbench, lab, assurance, operations, review, workflow, monitoring, chart, science and evidence-discovery. The first combined run revealed stale governance fixtures (new public startup fetches) and a stale science fixture (expanded historical mappings). Their fixtures now explicitly supply public endpoints or a previously initialized workspace and assert the actual published coding cohort. No production permission assertions were removed.
- Native Chromium offline frontend/worker regression passed with mocked HTTP APIs: constraint changes, diagnostics, evaluations, locked decisions, theme, inline import, live weights, comparison/validation handoff and all five mobile-view overflow checks. This suite covers the no-match startup state and manual cohort attachment; the new zero-click matched startup is exercised by the separate DOM fixture below, not a live-browser provider test.
- Static structure passed: 217 unique IDs, labels, ARIA references, assets/imports and JS syntax.

## Focused checks

- 466-listing synthetic catalog / 150 mocked feed associations: automatic six-card shortlist, unchanged budget/minimum quality/maximum latency, no invented speed, no eligible winner and no inference requests. Collapsed full list, eight-row pagination, search and direct per-row attachment tested. Golden-set navigation tested.
- Actual bundled Aider historical record: exact reported/derived Wilson bounds drawn in the chart with sample count and discovery-only score range, despite missing latency. Existing measured-latency workload and interval regressions also passed.
- Catalog association scope and exact matching retained; original upstream names and IDs preserved. No new benchmark scores were added.

## Limits

Actual OpenRouter catalog/feed availability, live coverage, real provider inference and workload timing were not tested. A fixture count is not live evidence coverage. If there are no safe associations or complete qualifying measurements, an empty or zero-eligible state is still correct. Browser checks used offline mocks. Full accessibility audit, production hosting and deployment verification are outside this run. No paid calls, credentials or cloud changes were made.

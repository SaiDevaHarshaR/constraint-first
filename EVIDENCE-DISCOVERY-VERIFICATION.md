# V15.4 verification

- JavaScript full unit suite: 160 passed, zero failed.
- Targeted backend suite: 17 passed, 5 subtests passed (`test_catalog_benchmarks.py`, `test_platform.py`); covers feed normalization/deduplication/ambiguity, timestamps, absence of fabricated n/CI, cached fallback, and existing platform checks. The full backend suite exceeded the bounded test time and was not completed in this release. Previous V15.3 results are historical.
- Targeted DOM checks: new first-run/one-row workflow, prior cohort workflow, actual chart geometry/interaction passed. First-run fixture used 466 synthetic test listings and 150 mock feed associations, not real market coverage. The full UI fixture chain was not completed in this release.
- Native Chromium: previous integrated offline browser suite passed on final code, including frontend and actual worker, mocked APIs, cohort attachment, live priorities, locked decision, theme and five-view mobile overflow. The new first-run case was additionally covered by the DOM test, not a native live-provider test.
- Static checks: 217 unique HTML IDs, valid asset links/imports and JS syntax, label/ARIA checks.
- Reproduction test: source identity, frozen decision replay, original named metric and flags, tamper detection covered by JS suite.

The bundled historical ID union is 47. Actual live OpenRouter feed match count, live price and latency values, and deployment remain unverified. No invented measurements or inference were used. No production certification.

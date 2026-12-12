# V14 release verification

**Source release:** Constraint First 14.0.0  
**Date:** 12 December 2026  
**Runtime:** Node 24.24.0 / Python 3.12.16 in the build environment

## Results obtained

| Check | Result | Retained evidence |
|---|---|---|
| JavaScript unit/algorithm tests | 112 passed; 0 failed | `verification/node-tests.txt` |
| Python API, authentication, persistence, governance and integration tests | 122 passed; 0 failed | `verification/backend-tests.txt` |
| Application and chart DOM/API fixtures | 10 executable scripts passed, including 6 operations and 4 review subtests; 0 failed | `verification/dom-tests.txt` |
| Static interface/source checks | 199 unique static HTML IDs; labels/ARIA references, linked files/imports, numeric defaults, JS syntax, five views and responsive declarations pass | `verification/static-checks.txt` |
| Backend compilation / integration CLI | Passed | `python -m compileall -q backend`; `python backend/integration_adapter.py --help` |
| Actual local HTTP boot | Passed: version 14.0; guest HTML and six assets 200; private operations without an account 401; `Cache-Control: no-store` | `verification/local-http-smoke.json` |
| Performance | Computed on 466, 1,000 and 5,000 explicit test fixtures; source hashes recorded | `PERFORMANCE.md`; `tests/engine-performance.json` |
| V14 native browser rendering | **Not verified**: installed Chromium launcher points to a missing binary, exit 127 | `tests/BROWSER-QA.md`; `tests/browser-engine-performance.json` |
| Live inference / provider availability | Not exercised; all model responses in tests are explicit mocks or recorded test fixtures | No paid calls or external model calls were made |
| Remote V14 deployment | Not performed | Public supplied URL was observed running V13 |

The UI fixtures execute actual application modules in a DOM double. They do not render CSS, establish native Worker scheduling, test a screen reader, or prove visual contrast/focus/overlap. Native fixture JavaScript bundles for the application, worker and lab were syntax-checked. An offline mock is not a successful request to a real model provider.

### Manual delivery and native CI fixture correction

The user requested replacement files for a manual update. No GitHub commit, pull request, merge or Render deployment was performed. The replacement bundle was compared against `SaiDevaHarshaR/constraint-first` at main commit `3c0496a5341516edaa970424c4b5ded448f29152`; the existing application files targeted by the patch match the frozen V13 baseline. Existing legacy release metadata is refreshed to describe V14 and the active package scope.

The native application fixture previously expected a Worker to start after loading four examples, although small-pool calculations deliberately run synchronously. It now opens Portfolio and runs **Find feasible traffic splits**, then requires a completed worker result before checking worker creation. This corrects the test expectation and exercises a real product operation. Workflow names now say V14, native benchmark JSON is retained, and an assertion failure attempts a screenshot before closing the browser. Python/JavaScript bundle syntax, workflow YAML and the portfolio UI handler were checked; the amended native fixture itself still requires a working Chromium installation.

## What changed and was exercised

### Evidence and deterministic decisions

New strict-policy tests cover missing/fictional/stale sources, exact endpoint identity, original dates, sample counts, interval confidence, selected workload/load scope and multiple quality dimensions. Evidence failures are non-relaxable before ranking. Exploration can retain user estimates while separately exposing evidence gaps.

Conservative selection uses supported quality lower and response upper bounds, not guessed uncertainty. Point estimates remain attached and the interface labels the active basis. The review time is explicit and frozen in the artifact. Current artifacts carry policy/readiness/point/bound details; frozen V12 and V13 verifiers reproduce earlier records and reject re-signed result tampering.

The source includes normalized score components, weight sensitivity, ablation, dominance/gap explanations, named dimensions, editable two-scenario comparisons and bounded routing optimization. Existing arithmetic, incompatible scale, unknown-rate, queue stability, retry/fallback and P50/P95 composition regressions remain passing.

### Connected validation

The Select shortlist and saved-decision paths preserve exact fixed model IDs, pins, dataset identity/version/hash and originating decision hash. Staging does not call inference. Supplied-answer drafts are per model; failed, missing, ungraded and successful records remain distinct. Actual case results yield Wilson or seeded bootstrap intervals; measurement time stays separate from import/review time.

The dataset editor retains up to 200 cases. The configured host call cap is honored without silently dropping cases or models. A 2×20 exact-case fixture exercises a deliberately configured 40-call plan; default caps reject an oversized plan. Judge requests and failed attempts remain part of quota accounting.

Computed response intervals require explicit attachment. Tests preserve original source/date/sample arrays and reject stale-profile or locked-snapshot attachment. Mode changes, additional quality requirements, evidence policy, shortlist and lock/unlock state are exercised through actual root handlers.

### Permissioned team records

Tests exercise account/team isolation, role-based comments and writes, self-review prevention, independent reviewer quorum, active objections, member revocation, governance revision and server recomputation of archived exact answers/intervals. Repeated tasks cannot inflate distinct-case evidence. Original imported measurement time is required for freshness. Optional P95 gates require actual measured samples.

The latest authorized workspace selection propagates across Decisions, Operations and Evaluations. Delayed responses and invalid events cannot replace it; newly created team IDs require refreshed membership. Guest “Continue local decision work” reveals the records pane rather than scrolling hidden content.

Append-only records and scoped audit-chain checks cover ordinary edits, checkpoint mismatch and mutation detection. The UI verifies and exports the authorized scope. Hashes and SQLite triggers are not external signatures and cannot protect against an administrator rebuilding the database and chain; retain independent checkpoints and backups.

### Operations

Cumulative USD rules sum submitted events in UTC calendar-month or rolling-24-hour windows. Tests cover unknown costs, idempotency, repeated breaches, persisted episode state, recovery and missing-data behavior. Acknowledgement and recovery are different events. Schedule creation remains non-spending; live benchmark enable/run permissions remain bound to the creator's key, dataset and quota.

Published policy sets expire after 60 seconds. The supplied consumer validates integrity, current server approval gates and exact pins, selects deterministic shares, and permits one explicitly retryable fallback. Expiry is rechecked before fallback. This does not install a router or configure another company's feature-flag service; the consuming application supplies transport and telemetry.

## Scale evidence

The complete timing report records 15 repetitions after warm-up and hashes of nine relevant source files. Example 5,000-candidate results:

| Computation scope | Median | P95 |
|---|---:|---:|
| Core mixed-model calculation/ranking/Pareto | 21.728 ms | 93.785 ms |
| Strict checks with incomplete catalog-like metadata | 98.809 ms | 154.985 ms |
| Strict checks with complete synthetic evidence and 100 response samples per candidate | 212.960 ms | 278.723 ms |
| Strict checks plus diagnostics and 40-model portfolio optimization | 379.477 ms | 451.724 ms |

These are Node CPU measurements on one host, excluding browser rendering, Worker message copies, networking, inference and bootstrap resampling. Large analysis uses a Worker with stale-job cancellation. The report does **not** promise universal sub-100-ms end-to-end interaction; the heavier checks exceed 100 ms even before rendering.

## Public deployment observation

The user-supplied `https://constraint-first-demo.onrender.com/#select` was inspected in the cloud browser as a guest. Its footer reported V13. Budget changes updated the selected recommendation and chart; unknown applicable cached rates prevented a false cost recommendation. “Continue local decision work” was reproduced failing to reveal hidden records. That source bug is fixed and covered by a V14 DOM regression.

This remote inspection is a **V13 baseline**, not evidence of V14 deployment or V14 visual correctness. No private account was accessed or live prompt run. The new release displays both frontend and API versions and explicitly flags a mismatch.

## Remaining deployment acceptance

Run the included browser fixtures where Chromium/Chrome exists, then check dark/light, mobile, keyboard and screen-reader behavior on the actual intended host. Verify HTTPS/cookie behavior, persistent disk restart/restore, real invitations, two independent reviewer accounts, scheduler execution on an awake host and actual upstream endpoint availability with a deliberate call budget.

Real task quality, workload representativeness, provider residency/licensing and billed spend cannot be manufactured or certified by passing these software tests. The code supplies the evidence, permissions and operational enforcement paths; populate and review them before a production decision.

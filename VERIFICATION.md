# V13 release verification

**Release date:** 12 December 2026. **Application:** 13.0. **Engine:** 13.0.0.

The results below apply to the actual source included in this package. External provider responses are mocked in automated tests. No live inference, deployment, production traffic switching, recurring schedule activation or external notification was performed.

## Results actually obtained

| Gate | Result | Evidence |
|---|---|---|
| JavaScript engine, evidence, statistics and decision artifacts | **93 passed; zero failures, skips or cancellations** | `verification/node-tests.txt` |
| Python APIs, authentication, storage, operations and measurement | **103 passed in 11.806 seconds** | `verification/backend-tests.txt` |
| Actual frontend modules in DOM/chart fixtures | **All six scripts passed** | `verification/dom-tests.txt` |
| Static HTML, linked assets/imports, labels/ARIA and JavaScript syntax | **Passed; 197 unique static IDs and five main views** | `verification/static-checks.txt` |
| Core and heavy analysis timing | **Measured at 466, 1,000 and 5,000 candidates** | `PERFORMANCE.md`, `tests/engine-performance.json` |
| Native-browser fixture Python/generated JavaScript syntax | **Compiles** | `tests/browser_v12_offline.py`, `tests/browser_v12_lab.py`, `tests/benchmark-browser-engine.py` |
| Native Chromium rendering, interaction and input-to-paint timing | **Not run here** | `tests/browser-engine-performance.json` records `blocked_missing_browser` |
| Live provider, deployed HTTPS/cookies and retained disk | **Not run** | Requires the selected host and operator-configured provider connection |

Runtime: Node 24.24.0 and Python 3.12.16. CI uses Node 24 and Python 3.12. Backend dependencies are pinned. Historical fixture filenames are retained for compatibility; their current contents exercise V13.

## What the checks establish

### Calculation, evidence and ranking

The suites cover token/TCO costs, applicable cache/batch rates, retries, discounts, fixed costs, volume scaling, conditional pricing and explicit currency conversion. Missing applicable rates remain unknown. Ranking components and the hard-filter-then-rank sequence are asserted. Weights are normalized against the declared budget/latency limits, not the changing candidate pool.

Named quality requirements preserve their separate scales. Tests include custom dimensions, dotted and prototype-like dimension names, unavailable evidence, demo separation and simultaneous minima. Optimized strict and interval Pareto calculations are compared with exhaustive fixtures; equal objective triples do not dominate one another.

Empirical latency tests cover exact workload scope, raw successes/failures, mean/P50/P95, small samples, seeded resampling, and M/M/c assumptions. Queue estimates reject unstable or incompatible load and cannot manufacture tail percentiles. Portfolio checks cover explicit classes, allocation search, fixed costs once, serial fallback and rejection of invalid P50/P95 composition.

### Portable and locked decisions

Artifacts preserve exact candidate/input order, score components, multiple quality checks, measured latency profiles/summaries, source metadata, engine version and integrity hashes. Unknown nested credential/configuration fields are removed. Mutated or internally inconsistent records are rejected, including altered latency summaries.

Frozen V12 artifacts are replayed with the included V12 engine/serializer. The regression fixture checks that sharing/exporting a locked V12 record preserves the original envelope and that unlocking or importing a later legacy scenario cannot reuse stale results. Integrity hashes do not authenticate an author's identity or notarize a database.

### Frontend state and workflow

The six scripts execute actual application modules against DOM doubles:

1. Root workflow: empty-first startup, explicit fictional examples, live budget/workload recalculation, diagnostics/scenarios, routing export, decision capture/link lock/unlock, model/governance edits and full JSON export.
2. V13 workbench: source-backed benchmark attachment, immediate cost controls with missing-rate handling, multiple quality requirements, editable scenario comparison, guest operations boundary, exact decision/model validation handoff and explicit P95 scope application.
3. V13 state transitions: custom dimensions, preserved relaxation data, frozen V12 export, lock/unlock gates, clean legacy imports, pending-result suspension and invalid-input cleanup. The fixture explicitly uses the worker fallback; it does not claim native Worker scheduling measurements.
4. Existing lab: local dataset revisions, actual imported-answer grading, human reviews, paired statistics, private review handoff, encrypted-key API fields without browser persistence and bounded guest trials.
5. V13 lab: exact endpoint/dataset/version/hash handoff, editor/viewer scopes, explicit judge ensemble, statistics/evidence application, timing-job progress and safe sample provenance, team Promptfoo import and timing export.
6. Actual SVG chart renderer: live boundary positions, failed-constraint explanations, point selection, chart modes, invalid-state clearing, supplied intervals, keyboard/orbit controls and the 800-mark display cap while retaining 5,000 brushable positions.

The root fixture stubs chart drawing; the separate chart fixture runs the real renderer. Provider requests and answers are mocked. These checks do not establish actual browser painting, mobile touch precision, visual contrast, absence of overlap or screen-reader compatibility.

### Backend, collaboration and operations

The 103 tests include API/authentication isolation, free-only calls and price guards, quotas, private jobs, immutable dataset/run revisions, model catalog normalization, evidence timestamps and stale fallback, fixed provider URL restrictions, native performance semantics and metadata history.

Service tests exercise ownership transfer, policy revisions, decision/run/model pin binding, frozen human review revisions, independent reviews, activation gates, membership revocation and invalid-policy behavior. Monitoring tests cover durable schedules/leases, paused defaults, creator-only benchmark authority, failure recovery, rules and acknowledged alerts. Integration tests cover scoped hash-stored tokens, expiry/revocation, membership checks, idempotent observations, metrics and approved-policy exports.

Bounded latency measurement tests cover request validation, per-user access, fixed free endpoints, existing quota/job controls, failures and cancellation. No real endpoint availability is established by mocked transport tests.

The suite also checks large decision payload bounds and public nested worker/module assets while blocking backend/private paths.

## Performance interpretation

Read `PERFORMANCE.md` for the measured medians/P95 values and `tests/engine-performance.json` for raw results, environment and source hashes. The report measures both core calculation and heavier sensitivity/ablation/interval/gap/portfolio analysis. The complete heavy pipeline exceeds 100 ms in worst-case fixtures.

Large-set computation runs in a worker with superseded-job termination and late-result protection. Diagnostic lists are bounded, catalog/table rendering is paginated, and chart mark counts are capped. Those are implemented responsiveness measures; they do not establish a universal sub-100-ms input-to-paint guarantee.

Timing uses fifteen repetitions after one warm-up. Nearest-rank P95 is the maximum of those fifteen samples and is not a stable population-tail estimate. Node measurements exclude DOM painting, worker-message copies, networking, database operations, optional bootstrap work and inference.

## Native-browser gate

The package includes native Playwright fixtures and browser-enabled CI. Their Python and bundled JavaScript compile. This execution environment has no working Chromium binary; the normal Playwright download returned HTTP 403. No alternative download or restriction bypass was attempted. No screenshots or native layout results are represented as verified.

Run where Chromium is available:

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/browser_v12_offline.py
python tests/browser_v12_lab.py
python tests/benchmark-browser-engine.py
```

The fixtures use offline API responses and the actual app modules. The root fixture bundles the real worker engine into a Blob Worker; it does not substitute fabricated analysis. Where its opaque test page lacks native SubtleCrypto, only SHA-256 uses a documented Python bridge. The deployed app needs HTTPS or localhost for its native browser crypto path.

## Checks on the selected host

Before inviting real users:

1. Run the native-browser fixtures, then inspect desktop/mobile, both themes, keyboard focus, reduced motion, table overflow and chart selection with the supported browser/user agents.
2. Confirm `/health` is 13.0, guest entry works, private routes remain protected and nested engine worker assets load from the actual HTTPS origin.
3. Verify account/team isolation with two invited users, independent approval and revocation behavior. Private identities cannot be validated using a guest-only test.
4. Test storage across a controlled restart and restore a private backup in an isolated instance.
5. Make one deliberate bounded provider run using the intended key and inspect actual errors, usage and returned provider identity. A catalog listing is not a successful inference test.
6. Enable the scheduler and one metadata schedule only when intended. Confirm retained history after restart. Benchmark schedules retain creator/key/quota ownership.
7. Connect the real policy consumer or observability system using a scoped token and verify its behavior when `gates.valid` becomes false.

These are environmental release gates. They are separated from passing source-level tests rather than described as completed cloud deployment, measured accessibility certification or external traffic enforcement.

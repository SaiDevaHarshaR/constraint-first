# V12 release verification

**Release date:** 12 December 2026. **Scope:** the actual source files in this package, with mocked external APIs. No paid inference, real credentials, hosted deployment or production traffic switching occurred.

## Results actually obtained

| Gate | Result | Evidence |
|---|---|---|
| JavaScript calculation, evidence, statistics and artifact tests | **63 passed, 0 failed/skipped/cancelled** | `verification/node-tests.txt` |
| Python API, accounts, storage, privacy, quotas and research tests | **73 passed, 0 failed** | `verification/backend-tests.txt` |
| Root UI, lab and chart DOM fixtures | **Passed** | `verification/dom-tests.txt` |
| Static HTML/ARIA links, assets, module syntax and view checks | **Passed: 197 unique static IDs; five views** | `verification/static-checks.txt` |
| Optimized engine timing fixtures | **Measured at 466, 1,000 and 5,000 candidates** | `PERFORMANCE.md`, `tests/engine-performance.json` |
| V12 native browser fixture syntax | **Compiles** | `tests/browser_v12_offline.py`, `tests/browser_v12_lab.py` |
| Native Chromium interaction/layout/contrast | **Not run here** | Browser binary absent; standard Playwright download returned HTTP 403 |
| Live provider, deployed HTTPS/cookies/durable disk | **Not run** | Requires the selected host and an operator-configured provider key |

Python runtime: **3.12.16**. JavaScript runtime: **Node 24.24.0**. Backend dependencies are pinned in `backend/requirements.txt`. CI uses Python 3.12 and Node 24.

## What the meaningful checks cover

### Arithmetic and evidence

The engine suites cover baseline and extended costs, cache/batch missing rates, discounts, fixed ownership costs, volume scaling, conditional tiers, explicit currency handling, hard limits and selected-dimension scale compatibility. A non-USD scalar cannot be silently treated as USD. Observed end-to-end latency is accepted only for an exact recorded workload and becomes unknown when the scope changes.

Optimized strict Pareto dominance and conservative interval dominance are compared with exhaustive implementations on randomized fixtures. Equal objective triples do not dominate each other. Weight-only caching and numerical candidate-pool independence are checked.

### Portable decisions

Tests create and verify complete artifacts, round-trip links, check Unicode/compression and size bounds, preserve exact input order/score components, reject mutated or incompatible-version results, and remove unknown nested credential fields. Measurement samples, dataset hashes and conditions survive export. Hash checks are integrity checks, not author authentication.

### Actual frontend modules with a DOM double

The root fixture executes actual app, research, review, evidence and lab modules. It checks empty-first startup, explicit examples, budget/support reactivity, optional blank distribution fields, exact component scores, diagnostic tabs, A/B scenarios, snapshot capture and lock/unlock, governance edits, selected-dimension evidence and full decision export.

It also verifies a **35% Nova / 65% Sage plan with 15% primary fallback**, including the computed $161.4875 fictional-workload estimate, exact plan fields, a full sanitized decision envelope and both integrity hashes. Exports remain disabled policies. A no-winner snapshot cannot emit a null-model template.

The root fixture stubs chart drawing. The separate chart fixture executes the actual SVG renderer against a DOM double, checking constraint boundaries, explanations, selection callbacks, supplied intervals, orbit controls, and the 800-rendered-point cap while retaining all 5,000 brushable positions.

The lab fixture checks local dataset versions, imported-answer grading, human reviews, paired statistics, exact endpoint handoff, optional guest trial limits/progress, provider-key input clearing/no browser persistence, and private review revision handling. Provider replies are mocked.

These tests do **not** establish real browser painting, visual overlap, touch precision, screen-reader compatibility or color contrast.

### Backend

Tests cover authentication and scope isolation, model/pricing normalization, quotas, free-only guards, private jobs, versioned datasets, run archives, human review conflicts, fixed judge identities, statistics, team roles/revocation, independent approvals, immutable decisions, encrypted keys, observed spend and monitoring. External network/provider calls are mocked.

### Performance

For the measured 5,000-candidate mixed fixture, full calculation had a **19.999 ms median** and **71.272 ms observed P95**. Fifteen repetitions were used; nearest-rank P95 is the maximum sample at that small repetition count. See the full report for the all-frontier case, weight-only updates, source hashes and exclusions.

This is an engine measurement on one shared runtime. It excludes DOM layout, diagnostics, compression, APIs, databases and inference, and does not establish a device-independent sub-100ms SLA.

## Native browser gate

The release includes native Playwright fixtures using the real HTML, CSS and modules with explicitly mocked network calls. They are configured in `.github/workflows/checks.yml` and were syntax-checked here. They have **not passed a native browser run in this environment**.

There was no usable installed Chromium binary. The normal Playwright install attempt failed with a CDN HTTP 403. No mirror retry or restriction bypass was attempted. No screenshots or visual results are represented as verified.

Run in browser-enabled CI or on your own machine:

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/browser_v12_offline.py
python tests/browser_v12_lab.py
```

These are offline application checks, not an HTTPS deployment test. If the opaque test page lacks native SubtleCrypto, the root fixture provides only a SHA-256 bridge to Python; the fixture documents that distinction. Actual hashing in the app requires HTTPS or localhost.

## Deployment acceptance checks

Before inviting real users:

1. Complete the native browser gates and inspect desktop/mobile in both themes. Check focus, dialogs, table overflow, chart selection and any reduced-motion settings you support.
2. Confirm the actual `/health` version/mode, public guest access, protected private endpoints, secure session behavior and exact origin settings.
3. Verify persistent storage across a service restart and perform a private backup/restore test.
4. With your own configured key, execute a small permitted free-endpoint run and inspect actual errors/usage. Do not assume a catalog listing guarantees service.
5. Use two invited accounts to check the deployed team membership/approval flow. Enable anonymous live trials or scheduled monitoring only deliberately.

These remaining gates need the actual deployment or a browser-capable runtime. They are stated separately from the passing offline tests.

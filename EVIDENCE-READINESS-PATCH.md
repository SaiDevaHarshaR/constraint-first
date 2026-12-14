# Constraint First V15 evidence-readiness compatibility patch

This patches the existing V15 source without changing the API contract, DB schema, auth, or Render configuration. It does **not** declare a production certification.

## New user-facing workflow

1. Open **Select**. Expand **Evidence readiness**. For each loaded model, inspect the missing source, freshness, sample and measurement requirements. The panel defaults collapsed and does not add a modal.
2. Click **Inspect evidence** to edit the model, **Run golden-set validation**, **Review decisions**, or **Download coverage report** for an offline JSON record.
3. To attach your own graded evidence, expand **Import your own measured quality**, select a real workspace model and fill in a versioned dataset scale, source HTTPS URL, measured date, and run ID.
4. Upload a **local CSV** containing `case_id,passed,latency_ms`. For example, a record might be `support-001,1,1200`. Every case ID must be unique; `passed` is binary 0/1; latency is optional milliseconds.
5. The importer requires at least 30 graded cases, calculates the exact observed pass fraction and a 95% Wilson interval, and reports descriptive P50/P95 only when at least 100 timing samples exist. It calculates a SHA-256 file fingerprint in secure browsers, but does **not** upload or retain the case-level source data.
6. Click **Attach to selected model**. The specific model's quality evidence includes the run ID, source, sample count, scale, score and conditional interval. **It is still user-supplied evidence, not independently authenticated.** Choose the same scale in the main constraints to rank comparable results. Timing is deliberately **not** copied into an endpoint SLA or decode-speed field.

## Files to replace/add

```
index.html                             REPLACE
app.js                                 REPLACE
assets/trust-audit.css                 ADD
assets/trust-audit-ui.js               ADD
assets/evaluation-import-ui.js         ADD
engine/trust-audit.js                  ADD
engine/evaluation-import.js            ADD
tests/trust-audit.test.mjs             ADD
tests/evaluation-import.test.mjs       ADD
```

The patch introduces **no dependencies**, **no DB migration**, **no API key change**, and **no automatic LLM calls**. It works in guest mode; attributed team records still require sign-in.

## Install locally / Render

1. Back up the repository and private data. Extract `replacement-files/` into your project root, preserving the folder structure. Keep `.env`, DB files and secret encryption keys unchanged.
2. Run `npm test`, `PYTHONPATH=backend python -m pytest -q backend/test_*.py`, then `python run.py`. Inspect Select / Evidence readiness and local CSV import.
3. Commit the exact changed files and manually push to the Render-connected GitHub branch. Confirm that `assets/trust-audit.css`, the two new JS modules and both new engine modules load with HTTP 200. Hard-refresh the browser.
4. **The API remains V15.0 for compatibility**; use the new Evidence readiness panel and importer to confirm the patch. Do not treat the unchanged `/health` version as proof of rollout.
5. If your live storage path is `/tmp/constraint-data`, hosted accounts, team approvals and datasets can be lost on deployment or restart. Establish a persistent volume or external database and verify restore before using team records.

## Status against the seven concerns

| Concern | Existing V15 support + this patch | Not established by code |
|---|---|---|
| Evidence | Provenance source fields, public Aider benchmark evidence, published schema, model-specific confidence inputs; **new readiness checklist + case-level CSV import** | Comparable trustworthy quality and actual peak-load latency for every provider/catalog model. Requires representative independently checked data. |
| Governance | Server-managed authenticated teams, approvals, immutable application events, policy gates, backup/restore | Host-controlled immutable offsite audit store, production data retention, penetration testing, identity verification and persistent deployment. |
| Cost/latency | Interactive caching, batch, retries, QPS/concurrency, pricing profiles; empirical scoped P50/P95 with enough samples | Accurate private provider discounts and capacity guarantees without production workload telemetry. |
| Validation | Shortlist handoff, versioned golden sets, exact-match and human/LLM-judge reviews; **new offline case import** | Live third-party evaluation without authorized provider access and actual test execution. |
| Operations | Telemetry ingestion, baseline drift rules, price changes, scheduler with backoff, service ownership, approval-gated routing policy | Reliable 24/7 host, configured alert transport, real enterprise provider/feature-flag integration credentials. |
| Scale/versioning | Paginated 5,000-model catalog, worker, hashes, pins, deprecation, freshness status, CI performance fixtures | A device-independent sub-100ms SLA or continuous availability without monitoring real deployment. |
| UX + advanced | Guest onboarding, chart controls, mobile styles, A/B scenarios, dimensions, two-class routing and fallback; **new nonmodal evidence action area** | Actual WCAG conformance and team usability without expert browser/assistive-technology verification. |

## Honest measurement boundaries

- No data source can supply accurate, comparable task quality and measured endpoint P95 for every model by default. Missing measurements must stay unknown.
- A 95% Wilson interval assumes independent Bernoulli cases; clustered cases, judge disagreements and dataset sampling bias weaken its interpretation. The interval is about this evaluated set, **not** a guarantee of accuracy on unseen tasks.
- A timed cohort's P50/P95 is descriptive, not a future response-time SLA; failed calls and censored timings need separate analysis.
- Local import is a useful beta capability, not an independently verified public benchmark pipeline.

## Verification evidence

- `npm test`: 135/135 passed (including new evaluation-import and trust-audit unit tests).
- Backend existing tests: 162 passed, plus three subtests.
- Individual DOM fixture runs have passed; the full sequential `npm run test:ui` exceeded this runtime's execution limit and should be checked in CI.
- Native Chromium navigation was blocked by host policy (`ERR_BLOCKED_BY_ADMINISTRATOR`) despite the browser executable being installed. Do not assume rendered-layout or accessibility certification from unit tests.
- No external inference or public deployment was performed.

## Optional durable-hosting configuration

- `render-persistent.yaml` is a separate paid-service Blueprint example. It **does not replace** the free `render.yaml` and does not migrate existing `/tmp` records automatically.
- `DEPLOY-PERSISTENT-CAREFULLY.md` documents migration, backup, independent approvals and restore testing. Review charges and account permissions before enabling.

Additional microbenchmark: checklist classification of 5,000 synthetic cards had 35.60 ms median / 63.15 ms P95 on this runtime across 25 trials, excluding browser rendering, provider requests and the rest of the ranking pipeline. This is **not** an interactive response-time SLA.

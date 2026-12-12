# Constraint First V14 — Evidence, review and operation

**12 December 2026 · HTML/CSS/JavaScript + FastAPI + SQLite · no frontend build step**

Select models from real workload constraints, attach source-backed evidence, validate on your own tasks, preserve a reproducible decision, and publish a reviewed policy for your application to consume.

V14 adds a strict evidence checklist, server-enforced review quorums and measurement gates, verifiable audit history, cumulative spend alerts, and an expiring routing consumer. These are implemented and tested controls, not certification of a deployment or a substitute for real measurements. See [ACCEPTANCE.md](ACCEPTANCE.md) for the eight audit areas and their precise limits.

## Run locally — no hosting or inference fee required

Extract this release into a new folder. In PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000/**. Use Python 3.12. The same process serves the frontend and API; stop the old separate port-5500 server. Leave API keys empty to use the calculator, import supplied evidence, evaluate existing answers and export decisions. Public catalog discovery requests metadata, not inference.

Local calculations and imported-answer review incur **$0 application/API fees**. No domain, subscription, JavaScript framework migration or paid model call is needed to exercise those paths.

## Upgrade safely

Back up your existing private storage and environment configuration. Replace the source, preserve your existing `backend/.env`, `CONSTRAINT_STORAGE_DIR`, databases and provider-key encryption secret, reinstall requirements, and restart. **Do not overwrite an existing environment file with the empty example.**

`/health` should report **14.0**; hard-refresh the page after updating. New tables and audit controls are added without replacing existing databases. Existing browser workspaces remain usable. V12 and V13 decision artifacts have frozen verifiers and are reproduced with their original engines. Existing services receive visibly marked legacy governance, retaining earlier behavior until an authorized owner appends a stronger revision.

## What changed in V14

| Area | New control |
|---|---|
| **Evidence readiness** | Explore/Strict policy with explicit source, observation date, sample count, interval, endpoint and load requirements. Every failed check names the missing evidence. Optional conservative bounds use lower quality and upper latency bounds. Unknown measurements remain unknown. |
| **Shortlist validation** | Stage the exact shortlist, model pins, dataset revision and decision context; preserve actual observation time separately from import/review time. The visual dataset editor now retains up to 200 cases. |
| **Service governance** | Versioned requirements; two distinct current reviewers for both the decision and policy by default. Active objections veto publication. Revocation and governance changes invalidate old publication gates. |
| **Server-derived evidence** | Regrade archived exact answers, deduplicate repeated tasks, recompute quality intervals, check measurement age and optional measured P95. Client readiness flags and supplied aggregate scores cannot grant approval. |
| **Audit and readiness** | SQL append-only controls, linked event hashes, full scoped verification/export and independent checkpoints. Workspace readiness distinguishes configured controls from verified evidence and deployment checks still needed. |
| **Observed spend** | Monthly/rolling-24-hour cumulative USD rules, persisted alert episodes and recovery, missing-data states and worker health. The ledger sums submitted costs; unknown or unreported charges are not zero. |
| **Policy consumption** | Published policies expire after 60 seconds. A consumer validates the document, applies stable traffic shares and permits one explicitly retryable pinned fallback through the application's own transport. |

### Existing capabilities retained

| Area | Implemented workflow |
|---|---|
| **Evidence** | Central evidence dialog, exact model IDs, per-provider prices and native reported performance percentiles, observation time/hash, explicit tier/region unknowns, and a small historical publisher benchmark pack with one-click attachment. |
| **Workload realism** | Visible cache-read, batch, retry, peak QPS and concurrency controls. Optional ownership costs, regional/FX profiles, empirical P50/P95 and explicitly accepted queue modeling remain separate from assumptions. |
| **Multiple quality requirements** | Choose one ranking axis and enforce additional named quality minima simultaneously. Reasoning, coding, instruction-following, safety and custom dimensions keep distinct scales. |
| **Validation** | Select/Decision → exact shortlist validation, dataset staging, an always-available supplied-output path, focused review/apply evidence, bounded free-endpoint load probes and explicit measurement scope. |
| **Statistical review** | Completion counts, Wilson/seeded bootstrap intervals, paired comparisons, exact significance tests where appropriate, multi-judge disagreement, human agreement/calibration, and imported-output methodology labels. |
| **Scenarios and routing** | Independently editable A/B constraint sets with a shared evidence set; exhaustive two-model allocation search on a declared grid for two workload classes, explicit fallback, alternatives and full evidence export. Manual split inspection is retained. |
| **Teams and services** | Scoped history/comments, immutable revisions, service ownership and transfer, completed-run binding, current model pins and reviewed pull policies. |
| **Monitoring and integration** | Durable schedules, leases/restart recovery, acknowledged alert inbox, scoped expiring tokens, Prometheus metrics, idempotent observation ingestion and a runnable integration adapter. |
| **Scale and interface** | Essential/Advanced modes, four-step workflow, paginated model discovery, worker-based large-set analysis with stale-job cancellation, responsive forms and keyboard-accessible controls. |

## First real decision

1. **Import.** Open Compare and load the live public catalog. Search by provider or exact model ID. No fixed count or generated model names are shipped as the real catalog.
2. **Attach evidence.** Select → Resolve evidence gaps. Review source, observation date and identity. If a bundled published benchmark matches the exact checkpoint, choose its metric explicitly. Otherwise supply a measured score/source or use your dataset. Unknown values remain unknown.
3. **Define traffic.** Enter monthly volume and hard limits. Set cache/batch/retry shares only where they describe your workload; applicable missing rates prevent a false cost estimate.
4. **Validate.** Send the recommendation or shortlist to the selected golden set. Exact IDs, pins and decision linkage are staged; an explicit Run starts provider calls. Guests can import actual outputs and grade locally. Record when the answers were actually measured; importing them today does not make old measurements fresh.
5. **Measure latency.** Evidence → Measure response times stages the fixed endpoint in Playground. Run or import a probe, inspect every attempt and accept its exact workload scope. P50/P95 remain unknown outside that scope.
6. **Decide.** Capture the current decision. Download JSON/Markdown/CSV or share a hash-verified locked link. For server collaboration, select an authenticated team scope.
7. **Operate.** Decisions → Services & approvals binds a team decision and completed benchmark to a service policy. By default, the author needs two independent eligible reviewers for both records. Review the evidence gates and then activate publication. The consumer must refresh and enforce the expiring configuration.

Atlas, Nova, Arc and Sage remain explicit **fictional practice models**. They are not benchmarked models, cannot gain real provenance by editing a number, and do not mix into the real recommendation pool.

## Evidence boundaries that matter

The public benchmark pack contains named historical results for four checkpoint families from the [Qwen Team report published 19 September 2024](https://qwenlm.github.io/blog/qwen2.5-llm/). The app distinguishes publication/check dates from an unknown evaluation timestamp. It does not claim independent replication, hosted endpoint equivalence, sample size or confidence bounds that the report does not supply. It does not claim that these older checkpoints are currently offered by a provider.

OpenRouter endpoint observations keep each route's prices, quantization, identity, TTFT percentiles and whole-response throughput together. **Whole-response TPS includes first-token delay; it is not decode speed.** Published P90/P99 are not converted into a fabricated P95. Provider aggregate latency does not establish your workload's end-to-end response distribution. See [the official latency guide](https://github.com/OpenRouterTeam/docs/blob/main/guides/best-practices/latency-and-performance.mdx).

The ranking formula is `100 × [wQ × Q/100 + wC × (1 − cost/budget) + wL × (1 − latency/limit)]`. It is not candidate-pool min/max normalization. Hard constraints filter first. Changing a soft weight cannot rescue a failed hard limit.

### Two explicit evidence policies

The calculator and an organization's publication gate serve different purposes. Their thresholds are configurable and recorded; passing one does not automatically pass the other.

| Policy | Defaults |
|---|---|
| Calculator Strict | Quality: at least 30 samples, measurement age at most 180 days, a compatible interval at confidence ≥95%, and exact endpoint attribution. Latency: at least 100 samples, age at most 30 days, matching endpoint/load scope. Pricing: attributable source observed within 7 days. |
| New service governance | At least 20 distinct graded cases, age at most 30 days, recomputed quality interval with lower bound ≥80/100 and width ≤25 points, two decision and two policy approvals, current catalog pins within one day. Imported runs are rejected by default. A measured P95 gate is optional and defaults to 100 samples when enabled. |

Both expose gaps rather than filling them with guessed data. Historical publisher scores can be useful in Explore mode and still fail Strict requirements. Imported evidence retains its declared provenance even when a service explicitly allows imports. Its `measurement_observed_at` is required for freshness; archive/review timestamps cannot replace it. Review notes are not proof of provider identity.

## Collect evidence within a deliberate call budget

Defaults remain **12 calls/account/day**, **24** for the existing Pro entitlement, **24 calls per benchmark**, and a **40-call global daily cap**. All built-in inference remains free-endpoint-only; judges and failed attempts also consume calls. The default normal-account allowance cannot collect a 20-case run in one day.

An operator can explicitly allow a larger collection run in server configuration. For two models ×30 exact cases:

```dotenv
ACCOUNT_DAILY_CALL_LIMIT=60
BENCHMARK_CALL_LIMIT=60
DAILY_CALL_LIMIT=60
```

These values are examples, not enabled settings. The account/global range is 1–1000 and benchmark range 1–240. Two ×20 exact cases instead requires 40 available calls; that can satisfy the service sample minimum but not the calculator's default 30-sample quality minimum. Judge ensembles require more calls. Neither example meets a 100-sample latency requirement. Remaining quota and upstream free-endpoint availability still apply; a preflight refuses an oversized run before calling providers. Raising limits does not enable paid models or start a run.

## Accounts, guest mode and data

Guest calculations, imported outputs, local datasets, human labels and portable decisions stay in the browser. They are usable without a cloud account but are not independently attributed team approvals. Clearing browser storage removes local-only work.

Set `ACCOUNT_MODE=multi` for optional guest access plus hosted invited accounts. Authenticated private/team records are stored in SQLite under `CONSTRAINT_STORAGE_DIR`. Team membership and roles are checked server-side. Authors cannot approve themselves; revoked members cannot retain policy publication or token access.

The default review workflow requires at least three eligible people: the author and two independent reviewers. Current votes are counted once per reviewer. A rejection or request for changes must be resolved; repeated approval clicks do not increase the quorum. Keep exported audit checkpoints off the application host. Database triggers/hashes detect ordinary edits, but a database administrator can alter storage; these are not notarized signatures.

Personal OpenRouter keys are stored encrypted only when the operator has configured `PROVIDER_KEY_ENCRYPTION_KEY`. Secrets are not returned to the browser or included in decision exports. Scoped integration tokens are shown once and stored as hashes. Freeform notes should still be reviewed before sharing.

Live prompts and judge material go through OpenRouter to the selected upstream provider. No claim of regional residency is inferred. All built-in inference is bounded and free-endpoint-only; free availability is not guaranteed.

Anonymous live trials remain off by default. `GUEST_LIVE_ENABLED=1` plus a server key enables the bounded trial path. Its quotas and limits appear before running. The full private benchmark/archive APIs remain authenticated. Importing existing outputs provides a non-inference guest path.

## Continuous monitoring

Create rules and paused schedules in Decisions → Monitoring & alerts. Enable a schedule explicitly. For background execution, the host must also set:

```dotenv
SCHEDULER_ENABLED=1
```

Run one application process on durable storage. Metadata schedules use fixed provider URLs. Benchmark schedules validate dataset/version and free-call limits. Stored runs, leases, next-run times, failures and acknowledgements survive restart; missed intervals are coalesced. Sleeping or stopped hosting does not execute schedules. Only a benchmark schedule's creator can enable or run its provider calls; a team owner can pause them.

Rules evaluate immediately when observations arrive. The enabled worker also checks rolling windows every minute without inference. Cumulative spend supports the UTC calendar month or rolling 24 hours; idempotent event IDs prevent duplicate ingestion. Do not submit both a summary charge and its underlying charges. Recovery closes an episode; missing observations do not clear an alert. Workspace readiness shows monitoring heartbeat/errors, quota, publication gates and audit integrity. Alerts remain in the app; no external messages are sent.

## Integration example

Create an appropriately scoped token in Decisions → Integrations. Put it in `CONSTRAINT_API_TOKEN` in your environment, not in source code.

```powershell
python backend\integration_adapter.py --base-url https://YOUR-HOST policies --output approved-policy.json
python backend\integration_adapter.py --base-url https://YOUR-HOST metrics
python backend\integration_adapter.py --base-url https://YOUR-HOST ingest --file observations.json
```

The adapter requires valid current server gates, content hashes and an unexpired policy before replacing its output. Policies expire after **60 seconds**; refresh them and fail closed if refresh fails or the document expires. `backend/policy_runtime.py` supplies stable share selection and one explicit retryable fallback through a transport you provide. Downloading/importing the module does not send inference or switch traffic. See [backend/V14-API.md](backend/V14-API.md) for the new contracts and [backend/V13-API.md](backend/V13-API.md) for the retained baseline. Promptfoo/lm-eval imports preserve unverified provenance and discard external configuration/keys.

## Run the checks

```powershell
npm test
npm run test:ui
npm run test:engine-performance
python tests/qa_static.py
cd backend
python -m unittest discover -p 'test_*.py'
cd ..
```

Browser-enabled CI/manual environments can run the included native Playwright fixtures and worker-interaction benchmark. The V14 backend suite passed **122 tests** with mocked providers. No additional provider call or paid operation was used to prepare this release. Local native Chromium was unavailable; inspecting an already deployed V13 page does not establish V14 browser behavior. DOM fixtures do not prove visual overlap, contrast, mobile touch or screen-reader compatibility.

Read [VERIFICATION.md](VERIFICATION.md) for actual results and [PERFORMANCE.md](PERFORMANCE.md) for full pipeline timings. The worst-case heavy computation exceeds 100 ms; it is moved off the interaction thread. No universal device-independent 100 ms SLA is claimed.

## Hosting

The free Render blueprint is suitable for disposable trials. Render documents sleeping instances and ephemeral local files; it cannot provide dependable SQLite team history or continuous schedules without durable, awake hosting. Use the persistent example for real team use after reviewing current hosting charges. See [DEPLOYMENT.md](DEPLOYMENT.md) and [Render's free-service limits](https://render.com/docs/free).

This package does not deploy itself or create hosting accounts. The remaining release gates are native-browser checks, the actual HTTPS/durable-storage deployment and a small operator-authorized live provider check.

## Documentation

- [START-HERE.md](START-HERE.md): shortest upgrade and first-run path.
- [ACCEPTANCE.md](ACCEPTANCE.md): every item in the latest audit, implementation and limits.
- [METHODOLOGY.md](METHODOLOGY.md), also `/methodology.html`: formulas, source standards and statistical interpretation.
- [DEPLOYMENT.md](DEPLOYMENT.md): startup, Render variables, authentication, persistence and backups.
- [VERIFICATION.md](VERIFICATION.md), [PERFORMANCE.md](PERFORMANCE.md): actual checks and measurement scope.
- [backend/V14-API.md](backend/V14-API.md), [backend/V13-API.md](backend/V13-API.md), [engine/API.md](engine/API.md): current and retained API/engine contracts.
- [CHANGELOG.md](CHANGELOG.md): release history.

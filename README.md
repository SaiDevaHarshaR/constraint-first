# Constraint First V13 — Evidence to operation

**12 December 2026 · HTML/CSS/JavaScript + FastAPI + SQLite · no frontend build step**

Select models from real workload constraints, attach source-backed evidence, validate on your own tasks, preserve a reproducible decision, and publish a reviewed policy for your application to consume.

This release adds working workflows across all eight categories in the latest audit. It does not invent quality scores for a whole catalog, remove identity from independent approvals, or describe unfinished deployment checks as production certification. See [ACCEPTANCE.md](ACCEPTANCE.md) for the item-by-item implementation and boundaries.

## Run locally — no hosting or inference fee required

Extract this release into a new folder. In PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000/**. Use Python 3.12. The same process serves the frontend and API; stop the old separate port-5500 server. Leave API keys empty to use the calculator, import supplied evidence, evaluate existing answers and export decisions. Public catalog discovery requests metadata, not inference.

Local calculations and imported-answer review incur **$0 application/API fees**. No domain, subscription, JavaScript framework migration or paid model call is needed to exercise those paths.

## Upgrade safely

Back up your existing private storage and environment configuration. Replace the source, preserve your existing `backend/.env`, `CONSTRAINT_STORAGE_DIR`, databases and provider-key encryption secret, reinstall requirements, and restart. **Do not overwrite an existing environment file with the empty example.**

`/health` should report **13.0**; hard-refresh the page after updating. New tables are created without replacing the existing databases. Existing browser workspaces remain usable. V12 decision artifacts have a bundled frozen verifier and are reproduced with their original engine rather than silently re-scored as V13.

## What changed in V13

| Area | Implemented workflow |
|---|---|
| **Evidence** | Central evidence dialog, exact model IDs, per-provider prices and native reported performance percentiles, observation time/hash, explicit tier/region unknowns, and a small historical publisher benchmark pack with one-click attachment. |
| **Workload realism** | Visible cache-read, batch, retry, peak QPS and concurrency controls. Optional ownership costs, regional/FX profiles, empirical P50/P95 and explicitly accepted queue modeling remain separate from assumptions. |
| **Multiple quality requirements** | Choose one ranking axis and enforce additional named quality minima simultaneously. Reasoning, coding, instruction-following, safety and custom dimensions keep distinct scales. |
| **Validation** | Select/Decision → exact-model validation, dataset staging, an always-available supplied-output path, focused review/apply evidence, bounded free-endpoint load probes and explicit measurement scope. |
| **Statistical review** | Completion counts, Wilson/seeded bootstrap intervals, paired comparisons, exact significance tests where appropriate, multi-judge disagreement, human agreement/calibration, and imported-output methodology labels. |
| **Scenarios and routing** | Independently editable A/B constraint sets with a shared evidence set; exhaustive two-model allocation search on a declared grid for two workload classes, explicit fallback, alternatives and full evidence export. Manual split inspection is retained. |
| **Teams and services** | Immutable records, independent decision/policy approval, service ownership and transfer, completed-run binding, current model pins, review gates and versioned approved pull policies. |
| **Monitoring and integration** | Durable schedules, leases/restart recovery, threshold rules, acknowledged alert inbox, scoped expiring tokens, Prometheus metrics, observation ingestion and a runnable integration adapter. |
| **Scale and interface** | Essential/Advanced modes, four-step workflow, paginated model discovery, worker-based large-set analysis with stale-job cancellation, responsive forms and keyboard-accessible controls. |

## First real decision

1. **Import.** Open Compare and load the live public catalog. Search by provider or exact model ID. No fixed count or generated model names are shipped as the real catalog.
2. **Attach evidence.** Select → Resolve evidence gaps. Review source, observation date and identity. If a bundled published benchmark matches the exact checkpoint, choose its metric explicitly. Otherwise supply a measured score/source or use your dataset. Unknown values remain unknown.
3. **Define traffic.** Enter monthly volume and hard limits. Set cache/batch/retry shares only where they describe your workload; applicable missing rates prevent a false cost estimate.
4. **Validate.** Choose “Validate on selected golden set” or “Validate this exact recommendation.” The model and decision linkage are staged; an explicit Run starts provider calls. Guests can import actual outputs and grade locally. Host-enabled guest trials have visible limits.
5. **Measure latency.** Evidence → Measure response times stages the fixed endpoint in Playground. Run or import a probe, inspect every attempt and accept its exact workload scope. P50/P95 remain unknown outside that scope.
6. **Decide.** Capture the current decision. Download JSON/Markdown/CSV or share a hash-verified locked link. For server collaboration, select an authenticated team scope.
7. **Operate.** Decisions → Services & approvals binds a team decision and completed benchmark to a service policy. A separate eligible reviewer must approve; activation publishes a pull configuration. Your application must consume it and enforce routing.

Atlas, Nova, Arc and Sage remain explicit **fictional practice models**. They are not benchmarked models, cannot gain real provenance by editing a number, and do not mix into the real recommendation pool.

## Evidence boundaries that matter

The public benchmark pack contains named historical results for four checkpoint families from the [Qwen Team report published 19 September 2024](https://qwenlm.github.io/blog/qwen2.5-llm/). The app distinguishes publication/check dates from an unknown evaluation timestamp. It does not claim independent replication, hosted endpoint equivalence, sample size or confidence bounds that the report does not supply. It does not claim that these older checkpoints are currently offered by a provider.

OpenRouter endpoint observations keep each route's prices, quantization, identity, TTFT percentiles and whole-response throughput together. **Whole-response TPS includes first-token delay; it is not decode speed.** Published P90/P99 are not converted into a fabricated P95. Provider aggregate latency does not establish your workload's end-to-end response distribution. See [the official latency guide](https://github.com/OpenRouterTeam/docs/blob/main/guides/best-practices/latency-and-performance.mdx).

The ranking formula is `100 × [wQ × Q/100 + wC × (1 − cost/budget) + wL × (1 − latency/limit)]`. It is not candidate-pool min/max normalization. Hard constraints filter first. Changing a soft weight cannot rescue a failed hard limit.

## Accounts, guest mode and data

Guest calculations, imported outputs, local datasets, human labels and portable decisions stay in the browser. They are usable without a cloud account but are not independently attributed team approvals. Clearing browser storage removes local-only work.

Set `ACCOUNT_MODE=multi` for optional guest access plus hosted invited accounts. Authenticated private/team records are stored in SQLite under `CONSTRAINT_STORAGE_DIR`. Team membership and roles are checked server-side. Authors cannot approve themselves; revoked members cannot retain policy publication or token access.

Personal OpenRouter keys are stored encrypted only when the operator has configured `PROVIDER_KEY_ENCRYPTION_KEY`. Secrets are not returned to the browser or included in decision exports. Scoped integration tokens are shown once and stored as hashes. Freeform notes should still be reviewed before sharing.

Live prompts and judge material go through OpenRouter to the selected upstream provider. No claim of regional residency is inferred. All built-in inference is bounded and free-endpoint-only; free availability is not guaranteed.

Anonymous live trials remain off by default. `GUEST_LIVE_ENABLED=1` plus a server key enables the bounded trial path. Its quotas and limits appear before running. The full private benchmark/archive APIs remain authenticated. Importing existing outputs provides a non-inference guest path.

## Continuous monitoring

Create rules and paused schedules in Decisions → Monitoring & alerts. Enable a schedule explicitly. For background execution, the host must also set:

```dotenv
SCHEDULER_ENABLED=1
```

Run one application process on durable storage. Metadata schedules use fixed provider URLs. Benchmark schedules validate dataset/version and free-call limits. Stored runs, leases, next-run times, failures and acknowledgements survive restart; missed intervals are coalesced. Sleeping or stopped hosting does not execute schedules. Alerts appear in the app; no external email/chat messages are sent.

## Integration example

Create an appropriately scoped token in Decisions → Integrations. Put it in `CONSTRAINT_API_TOKEN` in your environment, not in source code.

```powershell
python backend\integration_adapter.py --base-url https://YOUR-HOST policies --output approved-policy.json
python backend\integration_adapter.py --base-url https://YOUR-HOST metrics
python backend\integration_adapter.py --base-url https://YOUR-HOST ingest --file observations.json
```

The adapter verifies that published policy gates are valid before replacing its output. It does not change your production traffic. See [backend/V13-API.md](backend/V13-API.md) for all contracts, ownership and failure behavior. Promptfoo/lm-eval imports and existing exports provide evaluation interoperability; arbitrary provider secrets/configuration are not imported.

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

Browser-enabled CI/manual environments can run the included native Playwright fixtures and worker-interaction benchmark. This environment did **not** have usable Chromium, and the standard download failed. DOM-fixture checks do not prove visual overlap, contrast, mobile touch or screen-reader compatibility.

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
- [backend/V13-API.md](backend/V13-API.md), [engine/API.md](engine/API.md): new API and engine contracts.
- [CHANGELOG.md](CHANGELOG.md): release history.

# Start here — Constraint First V15

This is a **manual source update** for your existing HTML/CSS/JavaScript + FastAPI app. No frontend framework or build service is needed. Your supplied GitHub main was already V14; this update is based on commit `b00b8e868bd3d96dfd6a8f59c3572d6fdea0f252`.

## Apply the files

1. Keep a backup of your current source and private server storage. Preserve `backend/.env`, existing databases, and the original `PROVIDER_KEY_ENCRYPTION_KEY`.
2. Copy the contents of the update ZIP over the **repository root**, keeping the folders intact. Include its new files and `.github/workflows/checks.yml`. `MANUAL-UPDATE.md` lists every changed file. Do not upload private configuration or databases.
3. Install the updated requirements. Restart locally, or commit the files yourself to the branch connected to Render and let your configured deployment run.
4. Hard-refresh. `/health` must report `15.0`; the app connection status must show **Frontend 15.0 · API 15.0 · same release**.

From PowerShell, with an existing virtual environment:

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe run.py
```

For a new local folder, first run `python -m venv .venv`. Open **http://127.0.0.1:8000/**. The same process serves the page and API. Use Python 3.12; a separate port-5500 static server is unnecessary.

## Find the eight workflows

| Goal | Start here |
|---|---|
| Attributable public quality evidence | **Select → Published benchmarks**. Inspect an original run, find its exact catalog listing, acknowledge the historical scope, and attach its named coding metric. |
| Your own quality and measured latency | **Resolve evidence gaps / Evidence** → validate on your set or measure/import the endpoint. Preserve the actual observation date and workload. |
| Realistic cost and load | **Select → Workload assumptions**: cache, batch, retries, peak QPS and concurrency. The summary updates as you edit; unknown applicable rates remain blockers. |
| Same-set recommendation validation | Save/select a dataset, then **Validate recommendation / Validate shortlist**. Evaluations now has **Dataset → Validate → Review** steps and an explicit saved-set selector. |
| Team decisions, comments and approvals | **Decisions → Services & approvals** in an authenticated team. An author and two eligible independent reviewers are required by default. |
| Continuous observations and alerts | **Decisions → Monitoring & alerts**. Submit actual observations, capture a reference window, create a rule, and evaluate it. Background checks also need an explicitly enabled worker and awake host. |
| Your application integration | **Decisions → Integrations**: scoped token, expiring approved policy, observation/OTLP JSON ingestion, receipts and Prometheus metrics. See `backend/V15-API.md`. |
| Scenarios, portfolio and multiple quality requirements | The visible Select action buttons open A/B scenarios, bounded traffic/fallback search, and additional quality minima. |

## What the evidence library supplies

The bundled primary Aider source contains **69 published run configurations**, including **33 mapped runs across 26 exact IDs**. It preserves run dates, settings, integer counts, source revision and raw hash. **63 consistent full-suite rows** support a conditional, locally computed Wilson interval. This is historical coding evidence, not universal quality or a hosted-response SLA. Missing endpoint latency stays unknown until measured or supplied.

## Hosting and records

Keep `ACCOUNT_MODE=multi` for guest analysis plus optional authenticated collaboration. Private records require an actual persistent `CONSTRAINT_STORAGE_DIR`; `/tmp/constraint-data` remains disposable after redeployment. A source update cannot make temporary hosting durable. Use `backend/backup.py` and `backend/restore.py` with a new private destination; preserve the key-encryption secret separately. Details are in `DEPLOYMENT.md`.

Local calculations, public-source inspection and supplied-answer review require no paid inference. No model calls, hosting purchases, external notifications or deployment were made while preparing this package.

Read `VERIFICATION.md` for passed tests and remaining native-browser/host checks. V15 does not claim a universal sub-100-ms SLA or independently audited enterprise certification.

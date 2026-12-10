# Constraint First V10 — private pilot release

A complete upgrade of the V9 HTML/CSS/JS dashboard and Python backend, including the corrected V9.1 light theme. This is a deployable **single-workspace pilot**, not a production multi-tenant SaaS. All bundled example model metrics are illustrative. Live inference is free-only and requires an eligible OpenRouter account and existing API key. Never submit confidential data, patient information, credentials or private source code to external models.

## Start locally on Windows

1. Extract into a NEW folder. Do not overwrite the old working project. Stop the previous frontend and backend servers. Copy your existing `backend/.env` locally (not into Git) and, if required, the old `backend/datasets.sqlite3` after stopping both servers. Your browser-local workspace at port 5500 will not automatically migrate to the new origin on port 8000. Export old scenarios first; the JSON is a backup, not an automatic import.
2. From the extracted `constraint-v10` project root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe run.py
```

Open `http://127.0.0.1:8000` (one server serves both the UI and API). API docs: `/docs`. If you prefer the old split, use `python serve_frontend.py` from the project root and run `python -m uvicorn main:app --host 127.0.0.1 --port 8000` from backend. Only public frontend files are served. Never use a generic directory server over the backend folder.

For inference, set `OPENROUTER_API_KEY` in `backend/.env`, restart. See `.env.example`. For consistent judged scores choose a fixed currently available `:free` judge ID in `JUDGE_MODEL`, rather than the changing `openrouter/free` router. No key needed for the offline calculator. Failed generation does not trigger a judge call. Each provider request counts against the configured daily limit, even when it fails. Max 24 calls per benchmark. Free availability is not guaranteed. Never make the workspace public with an unprotected shared key.

## Features

- Select: hard constraints, weighted ranking, Pareto plots, unknown evidence handling, rejection explanations and individual relaxations. Existing four chart views, light/dark modes, comparison and UI animations retained.
- Compare: current public catalog prices/context, custom evidence, up to six options. Catalog prices are not universal model prices; the listing identifies a model vendor rather than an actual execution host. No made-up quality, speed or license facts.
- Playground: asynchronous provider streaming, incremental answer cards, SSE job snapshots with polling fallback, cancel, first visible text timing, end-to-end latency, reported usage/cost and reported output tokens per wall second. This is NOT pure decoding throughput: hidden reasoning and transport overhead can affect it. Generation speed is intentionally unknown unless supported by separate evidence. Cancel stops the local task but cannot guarantee that an upstream request has not already consumed quota.
- Evaluations: saved golden cases; choose semantic AI judge or exact text match (whitespace normalized, otherwise case-sensitive). Exact-match cost per correct answer uses only known reported generation costs for the exact cases. Failed/missing cost makes the aggregate unknown. Mixed rubric scores are not accuracy. Compare fixed models on the same dataset with a fixed judge. Review a completed benchmark's grade and first-text timing in the calculator; unknown license and decoding speed remain unknown until manually supplied. Never transfer a free-router aggregate to a concrete model.
- Evaluations / Workflow intelligence: natural-language requirement draft (explicit values only, user reviews before applying); recorded changes from successful catalog refreshes; cheaper qualified replacement advisor; opt-in experimental live route (two fixed free IDs, classifier + chosen model, ambiguous classification goes to hard branch). The existing routing simulator remains separate. The classifier can misclassify and adds time/cost; routing is not a guarantee of task quality.
- Export: scenario JSON, spreadsheet-safe CSV and browser Print / Save as PDF. Export benchmark/dataset JSON before a hosted restart. No additional report dependencies.
- Hosted mode: shared password for a single workspace, HTTPS origin, basic security headers, cross-origin write protection, global request throttle, daily SQLite call cap, restricted static files, free-only model allowlist and zero prompt/completion price ceiling. No self-registration, per-user isolation, payments or distributed workers. One workspace owner/authorized testers only. Do not offer access to strangers with one shared credential.

## Deploy a private pilot on Render

The supplied `render.yaml` is a deployment blueprint. It uses a free web service and a generated workspace password. Read Render's current service limitations first: https://render.com/docs/free. Free web services sleep and their local disk is ephemeral. Dataset records, price history and local quota counters can disappear after restarts; export data and use persistent storage for anything important. The upstream account's own quota still applies. Render free preview is not production hosting. Check included usage, account eligibility and billing rules before activating. A custom domain is optional.

1. Use an eligible GitHub/Render account; if account requirements require adult authorization, use an authorized adult-managed account. Create a **private** Git repository for this project. Upload files at the project root, not nested one level inside. Check that `backend/.env`, actual credentials, SQLite files and virtual environments are not in Git. The included `.gitignore` excludes them.
2. On Render create a Blueprint and connect that repository, or create a Python Web Service manually. Confirm Free plan. Build command: `pip install -r backend/requirements.txt`. Start command: `python run.py`. Health check: `/health`. Python version: `3.12.12`.
3. For manual setup, set `CONSTRAINT_DEPLOYMENT=1`, `WORKSPACE_USERNAME=owner`, `WORKSPACE_PASSWORD` to a unique random password of at least 20 characters, `DAILY_CALL_LIMIT=40`, `JUDGE_MODEL` to a permitted free model, and `CONSTRAINT_STORAGE_DIR=/tmp/constraint-data`. Add `OPENROUTER_API_KEY` only as a secret environment variable if using inference. Blueprint provides the equivalent variables; retrieve generated password from Environment and keep it private. Render automatically supplies its external HTTPS URL. For other hosts, set `WORKSPACE_ORIGIN` to the exact HTTPS origin. Do not put secrets in the frontend or in repository files.
4. Deploy. Open the actual generated HTTPS URL and authenticate with the owner username/password. Verify assets, theme switching, sample calculation, a free-model single prompt, streaming first-text timing, dataset save/export, and the selected benchmark. Use only non-sensitive tests. Verify `/backend/.env` and `/backend/datasets.sqlite3` return 404 after login; unauthenticated app requests must return 401.
5. Before inviting testers, run the checks below and use the release checklist. The ZIP has not been deployed to a real cloud account; actual cloud rollout and live model testing must be completed by the account owner.

For an existing host with durable disk, the Dockerfile runs one unprivileged process and uses `/app-storage`. Mount a writable persistent volume, set the deployment origin and password/key, and terminate HTTPS at a trusted reverse proxy. Do not expose the raw HTTP container to the internet. Keep one worker because active jobs are memory-local. Back up SQLite files consistently while stopped. Container build and reverse proxy configuration were not tested here.

## Regression checks (no inference credits)

From project root with Python requirements and Node installed:

```powershell
npm test
python tests/qa_static.py
node tests/ui-root-dom.mjs
node tests/ui-lab-dom.mjs
cd backend
$env:DAILY_CALL_LIMIT='1000'
python -m unittest discover -p 'test_*.py'
Remove-Item Env:DAILY_CALL_LIMIT
```

Tests mock provider traffic and exercise real FastAPI routes, the stream parser, auth and static asset restrictions, quota, price snapshots, exact-match grading, extraction and routing. DOM doubles test events, not real browser rendering. Tests isolate datasets and quota records in temporary directories; use a disposable checkout with no real key as an additional precaution. GitHub Actions configuration is included, not executed remotely here.

## Remaining before public SaaS production

- Confirm real provider availability, fixed judge behavior, SSE and cancellation over the hosted network; run real browser visual and accessibility QA.
- Public benchmark datasets/licensing review and measured, workload-specific throughput. Open-weights verification must be supplied per model. Add durable evidence storage and backups.
- Multi-tenant registration, isolated data, secure sessions, tenant-specific quotas, abuse controls, monitoring, incident response, privacy/terms and payments. A shared-password pilot is not multi-tenant authentication.
- A paid stable hosting tier or durable self-hosting if you require persistence. Free preview can lose data and quota counters on restart.
- Next.js migration is intentionally deferred: static frontend + one FastAPI process minimizes cost and complexity. No claim of live deployment, verified live benchmarks or revenue readiness.

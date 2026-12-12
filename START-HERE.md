# Start here — Constraint First V14

## What this download is

This is the complete HTML/CSS/JavaScript + FastAPI application, including the new evidence, review and monitoring controls. No frontend build or framework migration is required.

The public site `https://constraint-first-demo.onrender.com/` was inspected on 12 December 2026 and displayed **V13**. Preparing this source package does not update that service. Deploy this release through the repository and branch connected to your Render service, then check both versions.

## Run the new release locally first

Extract into a fresh folder. With Python 3.12 installed, open PowerShell in the folder containing `run.py`:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000/**. Local calculations, imported answers and exported decisions require no paid API call. The same process serves the frontend and backend; do not use a separate `python -m http.server` for this release.

For an existing installation, back up private storage first. Preserve the existing environment configuration, databases and provider-key encryption secret when replacing source. Never replace an existing environment file with the empty example. Keep secrets and databases out of the deployment repository.

## Five places to see the changes

1. **Select → Decision standard.** Explore estimates or require measured evidence. Inspect exact missing sources, dates, intervals, endpoint and load requirements. Refresh the recorded review time explicitly when reassessing freshness.
2. **Select → shortlist → Validate shortlist.** Stage up to six fixed models against the same golden set. Nothing runs merely from staging. Guests can grade supplied outputs; authenticated live runs show their exact call plan before execution.
3. **Evidence → measured response interval.** Compute a bootstrap interval and explicitly attach it. Conservative mode labels lower quality and upper response bounds; original measurements remain in the record.
4. **Decisions → Services & approvals.** Choose a team, assign an owner, inspect/revise evidence requirements, bind an exact decision and completed benchmark, then obtain independent reviews. A default new service requires the author plus two eligible independent reviewers. Legacy services are labeled until an owner explicitly revises their governance.
5. **Decisions → Workspace readiness / Monitoring & alerts.** Inspect actual configuration and evidence, verify/export an audit checkpoint, create cumulative spend rules, and review alert/recovery episodes. Background checks require both a deliberately enabled schedule and an awake configured worker.

The guest **Continue local decision work** action now returns to visible records. Decisions, Evaluations and Operations share the selected authorized workspace.

## Render upgrade

1. Confirm the repository and branch in the service's **Settings → Build & Deploy**. Update that source with this release, preserving private configuration/storage. Do not create an unrelated repository or upload databases.
2. Retain the build command `pip install -r backend/requirements.txt` and start command `python run.py`.
3. In **Environment**, set `ACCOUNT_MODE=multi` for optional sign-in plus useful guest access. Hosted deployment also uses `CONSTRAINT_DEPLOYMENT=1` and an explicit `CONSTRAINT_STORAGE_DIR` on an actual mounted persistent disk for durable accounts, team records and scheduling. A path name alone does not make storage persistent. Keep the existing encryption secret if personal provider keys are stored.
4. Deploy the updated commit. Open `/health`: its `version` must be `14.0`. Hard-refresh the app: its footer must say V14 and its connection status must show **Frontend 14.0 · API 14.0 · same release**. A mismatch is now visible.
5. Run the deployment checks in `DEPLOYMENT.md` and `tests/BROWSER-QA.md`, including mobile/theme/focus, account isolation, restart/restore and the three-person approval workflow.

Free disposable hosting can demonstrate local calculations. Durable organizational records and continuous monitoring need persistent storage and an awake host; current plan pricing and provider availability must be checked before purchasing. The included `render-persistent.example.yaml` is an example, not a purchase or deployed resource.

## Calls and measurement budgets

No live model calls were made to build/test this release. Defaults remain bounded: 12 normal-account calls/day, 24 calls/benchmark and 40 global calls/day. A judge also consumes calls. The visible calculator Strict policy defaults to 30 quality samples and 100 successful latency samples; service governance defaults to 20 distinct graded quality cases. These are separate configurable policies.

For a deliberate two-model ×30 exact-case collection, an operator may set these example limits, subject to available quota and provider limits:

```dotenv
ACCOUNT_DAILY_CALL_LIMIT=60
BENCHMARK_CALL_LIMIT=60
DAILY_CALL_LIMIT=60
```

These overrides are **not enabled in the package**. They do not enable paid endpoints or start jobs. Sixty quality calls do not satisfy a separate 100-sample latency requirement. Importing actual historical outputs remains available without new inference.

## Documents included

- `ACCEPTANCE.md`: every audit category, implemented control and remaining operational boundary.
- `VERIFICATION.md`: exact test results and what was not established.
- `METHODOLOGY.md` / `methodology.html`: formulas, provenance, uncertainty and governance semantics.
- `PERFORMANCE.md`: measured timings with source hashes and scope.
- `backend/V14-API.md`: endpoint contracts, quotas and integration examples.
- `DEPLOYMENT.md`: persistence, invitations, backups and hosted setup.

The release does not invent quality or latency for public catalog listings. It supplies the collection, attribution, review and enforcement workflow; real measured evidence must still be collected or supplied.

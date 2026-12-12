# Constraint First V12 — Auditable decisions

**Release:** 12 December 2026 · HTML/CSS/JavaScript + FastAPI + SQLite.

Choose an AI model from your budget, workload, quality evidence, response limit, context needs and open-weights preference. Hard constraints filter first; weighted preferences rank eligible candidates. Decisions preserve the evidence behind the result.

No frontend build step, hosted LLM subscription or account is required for the calculator. Local calculation and imported-answer review cost **$0 in application/API fees**. This is a single-instance beta with explicit evidence and operating limits. Native browser rendering, real provider inference and deployment were not verified here. See [ACCEPTANCE.md](ACCEPTANCE.md) and [VERIFICATION.md](VERIFICATION.md).

## Start on Windows

Extract into a new folder. Open PowerShell there:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000/**. Python serves the UI and API together. Python 3.12 is the tested configuration; Node is only needed for JavaScript development tests.

The default local mode needs no login. Leave provider keys empty for calculation, public catalog browsing, decision exports and local review of existing answers. Catalog discovery fetches metadata; it does not run inference. Stop older servers on port 8000 and use `run.py` instead of the old separate frontend server on port 5500.

## Upgrade an existing installation

1. Stop the application and back up the **existing private storage directory** and environment configuration. Retain the provider-key encryption secret separately if configured.
2. Replace source files, preserving `backend/.env`, hosting settings, the private storage path and all databases. Never upload those private files to Git.
3. Install the updated `backend/requirements.txt` and restart `run.py`.
4. Verify `/health` reports **12.0** and hard-refresh the page.

New storage tables are created by the application. Existing browser workspace keys are retained. Old fictional examples do not become verified evidence. See [DEPLOYMENT.md](DEPLOYMENT.md) for Render, accounts and recovery.

## Where everything is

| View | Workflow |
|---|---|
| **Select** | Workload and hard limits; recommendation, score components, missing evidence, sensitivity, uncertainty and routing plans. |
| **Compare** | Search/import public listings or cards, compare up to six candidates, edit evidence, inspect price/card history. |
| **Playground** | Explicit live prompts, progress, readable responses, individual failures, timings and usage. Guest live trials depend on host configuration. |
| **Evaluations** | Version golden sets, import actual outputs, exact/human grading, fixed judges and paired statistics. |
| **Decisions** | Full evidence snapshots, locked links, memos, team comments/approvals and observed monitoring. |

Help contains the optional spotlight tour. A fresh workspace starts empty. **Load example models** is an explicit arithmetic-practice action: Atlas, Nova, Arc and Sage are invented and labeled accordingly.

## Your first real decision

1. Choose **Browse real models**, then add a provider listing. Prices/context have source and observation metadata; quality and speed may remain unknown.
2. Choose **Add evidence**. Supply a measured score on a named evaluation scale, or identify it as an estimate. Add its source, method, date and conditions. Leave unsupported numbers blank.
3. Create a representative golden set in **Evaluations**. Guests can paste/import actual outputs and review locally; configured accounts can run bounded live benchmarks.
4. Review measurements before applying them. End-to-end timing can be accepted for a recorded workload; wall-time throughput is never disguised as decode speed.
5. Adjust limits/preferences. Inspect **Score & evidence**, then **Decisions → Capture current decision**. Export the full JSON or share a locked snapshot.

Missing required metrics, incompatible quality scales, unknown applicable pricing tiers and known expired availability prevent ranking. The UI explains which evidence or constraints need attention.

## Main V12 additions

- **Evidence:** exact upstream names/IDs, source URLs, observation times, hashes, versions/history, raw conditional pricing, editable quality dimensions and measured workload scope.
- **Pricing:** cache/batch/retry assumptions, tool/input overhead, request fees, discounts, volume scaling, fixed ownership costs, fine-tuning amortization and explicit regional/FX profiles. Non-USD scalar rates cannot silently enter a USD budget comparison.
- **Selection:** exact component scores, sensitivity, objective ablation, efficient Pareto analysis, dominance explanations, supplied intervals, labeled compromise heuristic, structured constraint gaps, saved A/B scenarios and volume curves.
- **Evaluation:** versioned datasets/run archives, imported-answer guest review, optional bounded guest live calls, benchmark handoff, fixed judges, human review, calibration, agreement, bootstrap/Wilson intervals and paired exact tests.
- **Decision closure:** complete JSON/Markdown artifacts, verified locked links, team roles, immutable revisions, comments, independent approvals and audit events.
- **Operations:** encrypted personal OpenRouter keys, observed-spend alerts, monitoring ingestion/reports, explicit scheduling CLI, Promptfoo/JSONL exports and disabled routing policy exports.
- **Interaction:** keyboard chart selection, brushing, 3D orbit controls, responsive review panels, progress indicators and reduced-motion support.

## Two corrections to the math audit

The score is **not candidate-pool normalized**. It uses `quality/100`, `1 − cost/budget`, and `1 − latency/limit`, multiplied by normalized weights. Another candidate can change rank, but not an existing candidate's numerical score by itself.

The support example changes average response length from **200 to 100 tokens**. That reduces estimated response time. Monthly output volume alone does not determine one answer's duration.

Read [METHODOLOGY.md](METHODOLOGY.md), also available at `/methodology.html`. A fictional score has no measured confidence interval. A public benchmark claim is not automatically task accuracy.

## Accounts, privacy and storage

Set `ACCOUNT_MODE=multi` for optional guest access plus private hosted accounts. Create invitations using `backend/manage_accounts.py` or the deployment bootstrap setting in [DEPLOYMENT.md](DEPLOYMENT.md).

Guest drafts/reviews stay in the browser. Private saves, datasets, runs, reviews and decisions use the configured server SQLite directory. Clearing browser data removes local-only work. Anyone receiving a portable decision link can read its evidence; review freeform notes before sharing.

Live prompts, judge references and responses pass through OpenRouter and the selected upstream provider. Private benchmark archives can retain prompts/answers. Personal keys are encrypted server-side only when `PROVIDER_KEY_ENCRYPTION_KEY` is configured; keys are not placed in browser storage or returned by the key-status endpoint.

Anonymous live generation is **off by default**. An operator may enable `GUEST_LIVE_ENABLED=1` with a server key. Its limits are two confirmed free models/run, 1,500 prompt characters, 512 output tokens, three calls/network/day and ten guest calls globally/day. Private live benchmark jobs remain authenticated. Failed provider calls count toward quotas.

All built-in live calls remain free-only and bounded. Spend reports distinguish known usage from unknown-cost attempts; they are not a provider billing reconciliation or financial cap. Optional sandbox billing is not a live payments implementation.

## Run checks

```powershell
npm test
npm run test:ui
npm run test:engine-performance
python tests/qa_static.py
cd backend
python -m unittest discover -p 'test_*.py'
cd ..
```

For native browser checks where Chromium installation is permitted:

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/browser_v12_offline.py
python tests/browser_v12_lab.py
```

GitHub Actions runs the V12 suites. DOM-double tests verify behavior, not rendered layout/contrast. Engine timings exclude rendering, API traffic and inference. See [PERFORMANCE.md](PERFORMANCE.md) and [VERIFICATION.md](VERIFICATION.md).

## Hosting and release limits

Local use has no hosting/domain fee and needs no inference. The free-host blueprint is for disposable trials. Real team persistence needs durable storage and backups; review current host charges before selecting the persistent example.

This release does not deploy itself, purchase services, install a schedule, enable anonymous inference or switch production traffic. Routed quality remains unknown until the actual policy is evaluated. Provider-specific feature-flag/observability adapters and multi-instance infrastructure require a selected integration target. Hashes are integrity checks, not regulated digital signatures.

## Documents

- [ACCEPTANCE.md](ACCEPTANCE.md): every audit item, implementation and boundaries.
- [METHODOLOGY.md](METHODOLOGY.md): formulas, statistical methods and interpretation.
- [DEPLOYMENT.md](DEPLOYMENT.md): startup, Render, account mode, keys and backups.
- [PERFORMANCE.md](PERFORMANCE.md): measured engine results and scope.
- [VERIFICATION.md](VERIFICATION.md): actual checks and outstanding environment gates.
- [backend/RESEARCH-API.md](backend/RESEARCH-API.md): API contracts and limits.
- [CHANGELOG.md](CHANGELOG.md): release history.

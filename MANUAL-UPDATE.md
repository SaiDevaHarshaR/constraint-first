# Constraint First V15 — files to change

This patch targets your V14 source at GitHub main `b00b8e868bd3d96dfd6a8f59c3572d6fdea0f252`. The 167 active V14 files matched that commit when checked. No GitHub change or deployment was performed for V15.

**Copy the contents of `constraint-v15-manual-update.zip` into your repository root, preserving folders.** It contains 59 replacements and 28 new files. No source deletions are required. Existing unrelated/legacy repository files can stay.

## Apply

1. Export important browser-only work. Back up your existing private server storage; the V15 backup utility supports `--source` to identify the old directory explicitly. See `DEPLOYMENT.md`.
2. Copy all update files together. Preserve your existing `backend/.env`, databases and provider-key encryption secret. Private files are not in the ZIP.
3. Install requirements and restart locally:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
   .\.venv\Scripts\python.exe run.py
   ```

4. For Render, commit these source changes yourself to its connected branch. Keep its build/start commands. Hard-refresh after deployment. `/health` must report `15.0`; the app must show **Frontend 15.0 · API 15.0 · same release**.
5. Check the GitHub workflow and native screenshots before accepting the update. All local algorithm/backend/DOM checks passed; native V15 rendering is still an explicit browser gate.

Your current `/tmp/constraint-data` setting remains ephemeral. Preserve records before redeployment and use an actual persistent storage mount for durable team history. Setting a different path name alone does not create a disk. `ACCOUNT_MODE=multi` continues to permit guest analysis and authenticated team functions.

## What to open first

- **Select → Published benchmarks:** real source-backed coding runs and exact catalog mappings.
- **Select task actions:** workload assumptions, A/B scenarios, portfolio/fallback and quality dimensions.
- **Evaluations:** Dataset → Validate → Review with explicit saved-set/model handoff.
- **Decisions → Monitoring & alerts / Integrations:** captured reference windows, actual telemetry receipts, OTLP JSON, drift/spend states and scheduler recovery.

`RELEASE-NOTES-V15.md` explains the new behavior. `ACCEPTANCE.md` maps all eight requested areas. `VERIFICATION.md` records the executed tests and limits. Full-source ZIP is an alternative to this patch; do not put the patch into a new empty folder by itself.

## Replace these existing files

- `.github/workflows/checks.yml`
- `ACCEPTANCE.md`
- `CHANGELOG.md`
- `DEPLOYMENT.md`
- `FILES.sha256`
- `METHODOLOGY.md`
- `PERFORMANCE.md`
- `README.md`
- `RELEASE.json`
- `SOURCE-MANIFEST.sha256`
- `START-HERE.md`
- `VERIFICATION.md`
- `app.js`
- `assets/assurance-ui.js`
- `assets/decision-artifact.js`
- `assets/operations-ui.js`
- `assets/workbench.css`
- `assets/workbench.js`
- `backend/backup.py`
- `backend/endpoint_evidence.py`
- `backend/integration_adapter.py`
- `backend/integrations.py`
- `backend/main.py`
- `backend/monitor_store.py`
- `backend/operations_api.py`
- `backend/operations_status.py`
- `backend/operations_store.py`
- `backend/registry.py`
- `backend/requirements.txt`
- `backend/review_store.py`
- `backend/scheduler.py`
- `backend/test_accounts.py`
- `backend/test_governance_v14.py`
- `charts.js`
- `index.html`
- `lab.css`
- `lab.js`
- `methodology.html`
- `package.json`
- `release-manifest.json`
- `run.py`
- `tests/BROWSER-QA.md`
- `tests/benchmark-engine.mjs`
- `tests/browser-engine-performance.json`
- `tests/browser_v12_lab.py`
- `tests/browser_v12_offline.py`
- `tests/chart-dom.mjs`
- `tests/decision-artifact.test.mjs`
- `tests/engine-performance.json`
- `tests/lab-v12-dom.mjs`
- `tests/lab-v14-dom.mjs`
- `tests/ui-v14-assurance-dom.mjs`
- `tests/ui-v14-operations-dom.mjs`
- `tools/build_methodology.py`
- `verification/backend-tests.txt`
- `verification/dom-tests.txt`
- `verification/engine-performance.txt`
- `verification/local-http-smoke.json`
- `verification/node-tests.txt`

## Add these files

- `MANUAL-UPDATE.md`
- `RELEASE-NOTES-V15.md`
- `assets/benchmark-library.js`
- `backend/V15-API.md`
- `backend/monitor_baselines.py`
- `backend/otlp_import.py`
- `backend/public_evidence.py`
- `backend/restore.py`
- `backend/storage_backup.py`
- `backend/telemetry_store.py`
- `backend/test_operations_v15.py`
- `backend/test_public_evidence.py`
- `backend/test_storage_backup.py`
- `data/aider-checkpoint-map.json`
- `data/aider-evidence.json`
- `data/sources/LICENSE-aider.txt`
- `data/sources/NOTICE-aider.txt`
- `data/sources/aider-polyglot.yml`
- `tests/browser_diagnostics.py`
- `tests/fixtures/v14-decision-artifact.json`
- `tests/http-persistence-smoke.py`
- `tests/public-benchmark-ui.test.mjs`
- `tests/ui-v15-monitor-dom.mjs`
- `tests/ui-v15-workflow-dom.mjs`
- `verification/backend-v15-operations-tests.txt`
- `verification/backup-cli.json`
- `verification/http-persistence.json`
- `verification/native-baseline.json`

## Integrity

`release-manifest.json` records each active file's size and SHA-256. `SOURCE-MANIFEST.sha256` and `FILES.sha256` match that manifest. The manifest/checksum files do not hash themselves. The patch was overlaid on the frozen V14 source and compared byte-for-byte with the full V15 package. No secret, database, virtual environment or compiled cache is included.

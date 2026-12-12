# Deploy and upgrade Constraint First V13

This release is ready for local verification and a small invited beta. These instructions do not mean a cloud deployment or live provider run has already been verified.

Commands and limits match [run.py](run.py), [the environment template](backend/.env.example), and [the research API](backend/RESEARCH-API.md).

## 1. Start locally — no paid service required

Use Python 3.12. From the extracted project directory in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000/**. `run.py` serves the frontend and API together. The calculator, catalog and local evidence workflow do not need an inference key. `start.bat` performs the environment/dependency/start steps on Windows; copy the example environment file separately when configuration is needed.

On macOS/Linux, use `python3 -m venv .venv`, then `.venv/bin/python -m pip install -r backend/requirements.txt` and `.venv/bin/python run.py`. Node is needed for the JavaScript tests, not to run the frontend. There is no frontend build step.

## 2. Upgrade an existing installation safely

1. Export important browser workspaces and decision files. Browser storage is separate from the server databases.
2. Identify the **existing** `CONSTRAINT_STORAGE_DIR` from your environment or startup banner. If unset locally, the default is the old installation's `backend` directory.
3. Back up that original storage before switching code. From the existing installation, with its normal environment loaded:

   ```powershell
   .\.venv\Scripts\python.exe backend\backup.py C:\ConstraintFirstBackups\before-v13
   ```

   Choose a new destination outside the repository. For a coordinated backup across databases, pause writes while it runs.
4. Stop the previous server. Update application code and dependencies while preserving `backend/.env`, the original storage directory and existing databases. Do not replace private configuration with the blank example file.
5. If the application folder changed, set `CONSTRAINT_STORAGE_DIR` to the original absolute storage path, or move a verified backup to a private destination with the service stopped. Copy the complete database set together. Keep secrets outside Git and public asset directories.
6. Install the new pinned requirements and start `python run.py`. Additive tables are created on use; existing accounts and datasets are retained. Legacy local datasets remain assigned to the local owner and are not automatically exposed to new accounts.
7. Confirm `/health` reports `version: "13.0"`. Check your own datasets and a saved workspace before resuming work. Keep the pre-upgrade backup until the upgrade is accepted; do not roll older code against newer private data without a restore plan.

## 3. Enable optional local accounts

Stop the server. In PowerShell, set a private directory **outside** the source tree:

```powershell
$env:ACCOUNT_MODE = 'multi'
$env:CONSTRAINT_STORAGE_DIR = 'C:\ConstraintFirstData'
.\.venv\Scripts\python.exe backend\manage_accounts.py invite
.\.venv\Scripts\python.exe run.py
```

The invite command prints a secret, single-use invitation valid for 24 hours. Open **Sign in → Create an account** and use it privately. Run the same command for another invited account. The CLI and service must use the same storage directory. Persist these settings in your private environment if wanted; terminal environment values otherwise apply only to that terminal.

`ACCOUNT_MODE=multi` keeps guest calculator access and adds optional sign-in. The older single-workspace password mode intentionally requires its shared password and does not provide the same guest flow.

## 4. Render: update your existing service

Both supplied Blueprint examples already set:

```yaml
- key: ACCOUNT_MODE
  value: multi
```

In the existing service's **Environment** page, check `ACCOUNT_MODE` is `multi`, then **Save and deploy**. Retain the matching entry in the Blueprint. Push the reviewed V13 changes to the service's existing connected branch; do not create a second service or replace unrelated Blueprint configuration just to change this variable. Render's environment instructions describe the save/deploy options: [Environment variables](https://render.com/docs/configure-environment-variables).

Current service commands are:

| Setting | Value |
|---|---|
| Runtime | Python |
| Build | `pip install -r backend/requirements.txt` |
| Start | `python run.py` |
| Health path | `/health` |
| Hosted mode | `CONSTRAINT_DEPLOYMENT=1` |
| Accounts | `ACCOUNT_MODE=multi` |
| Workers/instances | One |

For a new service, connect your reviewed repository with a Render Blueprint. `render.yaml` specifies a **Free disposable preview** and `/tmp/constraint-data`. Render documents that free services can spin down and lose local files, cannot attach a persistent disk, and do not have dashboard/SSH shell access. Use synthetic data and local exports there. It is not durable account or team storage. [Free service limitations](https://render.com/docs/free).

For an invited beta with retained accounts and datasets, adapt `render-persistent.example.yaml` into your existing service definition: it requests `plan: starter`, a 1 GB disk mounted at `/var/data`, and `CONSTRAINT_STORAGE_DIR=/var/data/constraint-data`. Preserve your existing service identity. Review Render's displayed charges before applying; this guide does not quote a hosting price. Only files beneath the mounted disk are persistent. [Persistent disks](https://render.com/docs/disks), [Blueprint specification](https://render.com/docs/blueprint-spec).

The Blueprint generates a `BOOTSTRAP_INVITE`. Retrieve it privately from service settings, register within its 24-hour validity, then remove the bootstrap environment value when no longer needed. If it expired, configure a **new** random value of at least 32 characters and redeploy. Reusing a previously seeded value does not renew an invite on retained storage. On services with shell access, `python backend/manage_accounts.py invite` creates additional invitations.

No OpenRouter key is needed for the calculator/catalog. Omit the optional key entry if you do not want live inference. Keep keys and bootstrap invitations in Render environment settings, never in YAML values, JavaScript or Git commits.

## 5. Runtime configuration

| Variable | Purpose / default |
|---|---|
| `CONSTRAINT_STORAGE_DIR` | Private absolute storage path; required explicitly for hosted accounts. |
| `OPENROUTER_API_KEY` | Optional server inference key. |
| `JUDGE_MODEL` | Defaults to `openrouter/free`; select a current fixed free model for reproducible judging. |
| `DAILY_CALL_LIMIT` | Global UTC daily provider-call limit; default 40, configuration range 1–1000. Failed attempts count. |
| `GUEST_LIVE_ENABLED` | Optional bounded anonymous generation; off unless set to `1`. |
| `PROVIDER_KEY_ENCRYPTION_KEY` | Optional Fernet secret required before users can save encrypted personal keys. |
| `OPENROUTER_METADATA_KEY` | Optional server-only metadata credential if the provider endpoint-evidence API requires one; never used for inference. |
| `SCHEDULER_ENABLED` | Defaults to `0`. Set to `1` to permit the durable worker to execute individually enabled schedules. |
| `WORKSPACE_ORIGIN` | Exact HTTPS origin for hosting outside Render; Render's `RENDER_EXTERNAL_URL` is used when available. No trailing path. |
| `PORT` | Defaults to 8000; Render supplies its port. |
| `FORWARDED_ALLOW_IPS` | Trusted reverse-proxy addresses; default `127.0.0.1`. Do not trust arbitrary forwarded headers. |

Normal account limits are 12 calls/day, or 24 for the existing Pro entitlement, within the global cap. A live benchmark is bounded to 24 generation/judge calls. Provider limits can be lower. The app retains its free-only model policy and price guards; there is no automatic paid fallback.

### Optional guest inference

Set `GUEST_LIVE_ENABLED=1` only when you intend to share the server key's free allowance. Hosted guest trials need multi-account mode and a configured server key. Health reports whether the feature is available. The trial permits 1–2 current free endpoints, at most 1,500 prompt characters and 512 output tokens, three provider calls per network/day and ten guest calls globally/day. Judges, private datasets, archived runs and account endpoints remain protected. A proxy can group guests into one network quota. Disabling the setting stops the public inference path; calculator access remains available.

Quota counters live in SQLite. Keep them on durable storage to preserve daily limits across restarts; a disposable filesystem cannot provide that guarantee.

### Optional personal keys

Generate a Fernet secret once on your trusted machine:

```powershell
.\.venv\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Store the printed secret as `PROVIDER_KEY_ENCRYPTION_KEY` in private server configuration, and retain a separate secure backup. It is not an OpenRouter key. Users can then save their own OpenRouter key through the app; only masked status is returned. Keys retain the same free-only/call-cap policy. Changing or losing the encryption secret without re-encryption makes saved keys unreadable. Deleting a saved key does not revoke it at the provider.

## 6. Storage, backups and monitoring

The server uses these private SQLite files:

| Files | Contents |
|---|---|
| `accounts.sqlite3` | Accounts, hashed credentials/sessions, saved workspaces and summary history. |
| `datasets.sqlite3` | Private datasets and immutable revisions. |
| `quota.sqlite3` | UTC call counters and guest quota salt. |
| `prices.sqlite3`, `catalog.sqlite3` | Observed price changes, catalog versions and snapshot manifests. |
| `research.sqlite3` | Teams, decisions, comments, approvals, benchmark answers, reviews and monitoring observations. |
| `provider_keys.sqlite3` | Encrypted personal keys and observed usage totals. |

Run `python backend/backup.py /private/backups/NEW_DIRECTORY` under the same storage environment. Each file is backed up using SQLite's backup API and checked for integrity. Keep backups off the application disk, protect them as private data, and test a restore with the service stopped. Online backups are consistent per database, not one cross-file transaction.

Monitoring does not run hidden provider calls. First plan an explicit benchmark:

```bash
python backend/monitor_cli.py --username alice --dataset-id YOUR_DATASET_ID --model vendor/fixed-model:free
```

Replace the example ID with a currently available free endpoint. Add `--run` to execute once, optional `--judge vendor/fixed-judge:free` for a fixed judge, or `--team-id TEAM_ID` for a shared report. Without `--run`, it only validates and prints a plan. For local non-account mode, omit `--username`.

A trusted operator can schedule this command with cron or Windows Task Scheduler. Use the same environment/storage and prevent overlap with interactive inference: the job manager is process-local. No schedule is installed by this release. Render disks cannot be shared with an independent cron service; use an appropriately designed authenticated scheduler/queue before scaling this architecture. [Render disk limitations](https://render.com/docs/disks#disk-limitations-and-considerations). API contracts and interpretation limits are in [backend/RESEARCH-API.md](backend/RESEARCH-API.md).

## 7. Release checks and launch boundaries

From the project root:

```powershell
npm test
npm run test:ui
python tests/qa_static.py
Push-Location backend
python -m unittest discover -p 'test_*.py'
Pop-Location
```

On the actual hosted HTTPS URL, verify health version 13.0, guest entry, asset loading, sign-in, two-account isolation, team permissions and storage surviving a controlled restart. Exercise live calls separately only with an intended key and budget. A passing offline suite does not establish provider availability or production uptime.

Keep this beta to one application instance on durable storage. It does not provide a distributed worker queue, account recovery/email verification, managed KMS, regulated signatures, production capacity guarantees or an independent security/accessibility certification. Spend alerts cover reported usage observed by this app, not every provider charge. Large archives can exceed server save limits and should remain local exports.


## V13 monitoring and service publication

1. Use durable storage and exactly one application process. Keep `ACCOUNT_MODE=multi` for hosted guests plus private records.
2. In Decisions → Services & approvals, select a team and service owner. Bind a team decision and completed benchmark with the same catalog pins. A distinct reviewer approves the exact decision and policy. Activate only after the displayed gates pass.
3. Your application pulls `/integration/policies` with a scoped token. Enforce `gates.valid`, route shares and fallback rules in that application. Publication itself does not switch traffic.
4. Create monitoring rules and paused schedules in Decisions → Monitoring & alerts. Set `SCHEDULER_ENABLED=1` in the host environment and restart; then explicitly enable the schedules you want. The default is off. Use Run once to check one saved schedule and inspect its run history.
5. Integration tokens use `CONSTRAINT_API_TOKEN` in the adapter environment. Store them as secrets, not command-line arguments. They are shown once, hash-stored, scoped, revocable and expire.
6. `OPENROUTER_METADATA_KEY` is optional if the provider endpoints metadata API rejects anonymous retrieval. It is used only for fixed metadata URLs, never for inference and never returned to clients. Inference keys are configured separately.

The free Render trial cannot keep an always-running SQLite scheduler: its instance sleeps and its filesystem is ephemeral. Use a paid instance with persistent disk for durable team records and recurring checks, or run locally on a continuously available machine with backups. These limits were checked against [Render free instances](https://render.com/docs/free) and [persistent disks](https://render.com/docs/disks) on 12 December 2026. Review current charges on Render before enabling a paid plan.

Private storage includes account/job/research/catalog databases. Backups contain private records; protect them and retain the matching key-encryption secret separately. Restart recovery preserves stored schedules and coalesces missed intervals. It does not replay a burst of every missed benchmark.

Only a benchmark schedule's creator can enable or manually run its provider calls, using that creator's private dataset, key and quota. A team owner can pause that schedule. Metadata-only schedules can also be run by the team owner. Switching an existing local installation to `ACCOUNT_MODE=multi` disables legacy `local` schedules and integration tokens; recreate them under the intended authenticated account instead of transferring private credentials implicitly.

### Final V13 checks on your chosen host

- Confirm `/health` is 13.0, guest entry works, private routes remain protected and nested engine worker assets load.
- Confirm the exact source/date/hash for a live catalog and provider route observation; test stale/error behavior.
- Use two invited accounts to approve and activate a team service policy, then revoke a reviewer and confirm validity changes.
- Exercise a low-quota free probe with your intended provider key, then inspect real failure/usage results.
- Enable one metadata schedule, restart the process, and inspect preserved history/next-run state.
- Test token scope, expiration/revocation, observation idempotency and the policy consumer's behavior when gates become invalid.

No remote host was deployed or billed while preparing this release. Browser fixtures and native worker interaction timing still need to run where a browser is available.

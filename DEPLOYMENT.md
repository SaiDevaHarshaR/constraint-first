# Deploy and upgrade Constraint First V15

This release is ready for local verification and a small invited beta. These instructions do not mean a cloud deployment or live provider run has already been verified.

Commands and limits match [run.py](run.py), [the environment template](backend/.env.example), [V14 operational contracts](backend/V14-API.md), and [the research API](backend/RESEARCH-API.md). No deployment, paid model call or external notification is started by these source changes.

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
3. Back up that original storage before switching code. Use the downloaded **V15** backup utility against the old absolute data path (replace both example paths):

   ```powershell
   .\.venv\Scripts\python.exe C:\Downloads\constraint-v15\backend\backup.py C:\ConstraintFirstBackups\before-v15 --source C:\ConstraintFirstData\existing
   ```

   Choose a new destination outside the repository. Pause all writes while it runs. V15 emits `BACKUP-MANIFEST.json`; backups from older utilities lack that manifest and are not accepted by the new verified-restore command. Retain any older backups separately for their original restore procedure.
4. Stop the previous server. Update application code and dependencies while preserving `backend/.env`, the original storage directory and existing databases. Do not replace private configuration with the blank example file.
5. If the application folder changed, set `CONSTRAINT_STORAGE_DIR` to the original absolute storage path, or move a verified backup to a private destination with the service stopped. Copy the complete database set together. Keep secrets outside Git and public asset directories.
6. Install the new pinned requirements and start `python run.py`. Additive tables are created on use; existing accounts and datasets are retained. Legacy local datasets remain assigned to the local owner and are not automatically exposed to new accounts.
7. Confirm `/health` reports `version: "15.0"`. Check your own datasets and a saved workspace before resuming work. Keep the pre-upgrade backup until the upgrade is accepted; do not roll older code against newer private data without a restore plan.
8. Review existing service governance. V13 services receive an explicit legacy-compatibility revision; they do not automatically acquire V14's stronger defaults. Appending new requirements preserves history and invalidates policies bound to the previous governance version. V12/V13 portable decisions retain frozen verifiers.

## 3. Enable optional local accounts

Stop the server. In PowerShell, set a private directory **outside** the source tree:

```powershell
$env:ACCOUNT_MODE = 'multi'
$env:CONSTRAINT_STORAGE_DIR = 'C:\ConstraintFirstData'
.\.venv\Scripts\python.exe backend\manage_accounts.py invite
.\.venv\Scripts\python.exe run.py
```

The invite command prints a secret, single-use invitation valid for 24 hours. Open **Sign in → Create an account** and use it privately. Run it again for each invited account. New service governance needs the author plus **two distinct independent reviewers** by default; one second account is sufficient for an isolation check but not for that review quorum. The CLI and service must use the same storage directory. Persist these settings in your private environment if wanted; terminal environment values otherwise apply only to that terminal.

`ACCOUNT_MODE=multi` keeps guest calculator access and adds optional sign-in. The older single-workspace password mode intentionally requires its shared password and does not provide the same guest flow.

## 4. Render: update your existing service

Both supplied Blueprint examples already set:

```yaml
- key: ACCOUNT_MODE
  value: multi
```

In the existing service's **Environment** page, check `ACCOUNT_MODE` is `multi`, then **Save and deploy**. Retain the matching entry in the Blueprint. Push the reviewed V14 changes to the service's existing connected branch; do not create a second service or replace unrelated Blueprint configuration just to change this variable. Updating an archive locally does not update that branch or your running site. Render's environment instructions describe the save/deploy options: [Environment variables](https://render.com/docs/configure-environment-variables).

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
| `ACCOUNT_DAILY_CALL_LIMIT` | Optional explicit account-call override, 1–1000. Omit to retain normal 12/day or existing Pro 24/day. |
| `BENCHMARK_CALL_LIMIT` | Maximum generation/judge calls in one benchmark; default 24, operator range 1–240. |
| `GUEST_LIVE_ENABLED` | Optional bounded anonymous generation; off unless set to `1`. |
| `PROVIDER_KEY_ENCRYPTION_KEY` | Optional Fernet secret required before users can save encrypted personal keys. |
| `OPENROUTER_METADATA_KEY` | Optional server-only metadata credential if required; fixed metadata requests may otherwise use the existing server inference key as authentication. No inference is started by metadata retrieval. |
| `SCHEDULER_ENABLED` | Defaults to `0`. Set to `1` to permit the durable worker to execute individually enabled schedules. |
| `WORKSPACE_ORIGIN` | Exact HTTPS origin for hosting outside Render; Render's `RENDER_EXTERNAL_URL` is used when available. No trailing path. |
| `PORT` | Defaults to 8000; Render supplies its port. |
| `FORWARDED_ALLOW_IPS` | Trusted reverse-proxy addresses; default `127.0.0.1`. Do not trust arbitrary forwarded headers. |

Default account limits remain 12 calls/day, or 24 for the existing Pro entitlement, within the global cap. The benchmark default remains 24 generation/judge calls. `/health.execution_limits.benchmark_max_calls` exposes the configured cap to the UI, and authenticated Workspace readiness shows remaining allowance. A preflight rejects runs that exceed remaining quota before making provider calls; each attempted call still reserves quota atomically. A preflight is not a reservation against concurrent use. Provider limits can be lower. The app retains its free-only model policy and price guards; there is no automatic paid fallback.

### Explicit evidence-collection budget

The calculator's default Strict policy needs **30 quality samples per model**. New service governance separately needs **20 distinct graded cases** and a passing recomputed interval. A normal 12-call allowance cannot complete either in one run. Choose thresholds appropriate to the service and configure quotas deliberately; no limit is increased automatically.

For two models ×30 exact cases, an operator could set:

```dotenv
ACCOUNT_DAILY_CALL_LIMIT=60
BENCHMARK_CALL_LIMIT=60
DAILY_CALL_LIMIT=60
```

For two models ×20 exact cases, set all three to `40` instead. That meets the default **service sample minimum**, not the calculator's default 30-sample quality rule; revise that separate policy explicitly if justified. Neither example establishes a 100-sample latency distribution. These calculations exclude judge calls; one judge for every candidate answer adds another call per answer, and an ensemble adds more. Caps only permit a planned run when sufficient allowance and eligible free endpoints exist. Setting them does not enable paid endpoints or run anything.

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
| `research.sqlite3` | Teams, decisions, comments, approvals, benchmark answers, reviews, governance/policy revisions, audit chain, observations, schedules, rule/alert state and scoped integration tokens. |
| `provider_keys.sqlite3` | Encrypted personal keys and observed usage totals. |
| `public-evidence.sqlite3` | Retrieved public benchmark source snapshots, revisions and hashes. |

Run `python backend/backup.py /private/backups/NEW_DIRECTORY` under the same storage environment. V15 writes a manifest with file hashes and sizes, uses SQLite backups and integrity checks, and refuses an empty/wrong source or an existing destination. Pause writes for a coordinated backup across databases. Keep the backup and original key-encryption secret separately from the application disk.

With the service stopped, restore **to a new private directory**:

```powershell
python backend\restore.py C:\ConstraintFirstBackups\before-v15 C:\ConstraintFirstData\restored-v15
```

The command verifies all files before creating its destination and refuses overwrites. Then deliberately set `CONSTRAINT_STORAGE_DIR` to that restored path, retain the original encryption secret, restart, and inspect existing accounts/records. Never use your only backup as the live storage folder. The HTTP acceptance fixture exercises this workflow on temporary local data; it does not verify a Render disk.

Use Decisions → Workspace readiness → Export audit checkpoint to retain a scoped archive and chain head separately from the host. `/audit/verify` accepts a prior checkpoint to detect incompatible prefix changes. SQL triggers reject ordinary updates/deletes of immutable records. An administrator can replace databases or drop triggers, so these hashes are not independent notarization and do not replace backups.

Monitoring does not run hidden provider calls. First plan an explicit benchmark:

```bash
python backend/monitor_cli.py --username alice --dataset-id YOUR_DATASET_ID --model vendor/fixed-model:free
```

Replace the example ID with a currently available free endpoint. Add `--run` to execute once, optional `--judge vendor/fixed-judge:free` for a fixed judge, or `--team-id TEAM_ID` for a shared report. Without `--run`, it only validates and prints a plan. For local non-account mode, omit `--username`.

A trusted operator can schedule this command with cron or Windows Task Scheduler, but the in-app durable scheduler is the preferred path for this single-process release. Do not run both for the same workload. Use the same environment/storage and prevent overlap with interactive inference: the job manager is process-local. No schedule is enabled by this release. Render disks cannot be shared with an independent cron service; use an appropriately designed authenticated queue before scaling this architecture. [Render disk limitations](https://render.com/docs/disks#disk-limitations-and-considerations). API contracts and interpretation limits are in [backend/RESEARCH-API.md](backend/RESEARCH-API.md).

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

On the actual hosted HTTPS URL, verify health version 15.0, guest entry, asset loading, sign-in, two-account isolation, the three-person default review workflow, team permissions and storage surviving a controlled restart. Exercise live calls separately only with an intended key and budget. A passing offline suite does not establish provider availability or production uptime.

Keep this beta to one application instance on durable storage. It does not provide a distributed worker queue, account recovery/email verification, managed KMS, regulated signatures, production capacity guarantees or an independent security/accessibility certification. Spend alerts cover reported usage observed by this app, not every provider charge. Large archives can exceed server save limits and should remain local exports.


## 8. V14 service governance, publication and monitoring

1. Use durable storage and exactly one application process. Keep `ACCOUNT_MODE=multi` for hosted guests plus private records.
2. In Decisions → Services & approvals, select a team and service owner. New services default to two independent current approvals for both decision and policy, at least 20 distinct graded cases, measurements no older than 30 days, recomputed quality interval lower bound ≥80 and width ≤25, and catalog pins within one day. Optional P95 gates use actual timings, with at least 100 samples by default. These thresholds are configurable organizational policy, not universal scientific certification. Bind a team decision and completed run with the same pins. Repeated identical tasks cannot inflate the quality sample count; active rejection/needs-changes votes veto activation.
3. Your application pulls `/integration/policies` with a scoped token. Documents expire after **60 seconds**. The included adapter checks current server gates, integrity and expiry before replacing its output; `backend/policy_runtime.py` implements stable traffic shares and one explicitly retryable pinned fallback through your supplied transport. Refresh before expiry and fail closed when gates fail or refresh is unavailable. A retained older file is not an excuse to serve after expiry. Publication itself does not switch traffic.
4. Create monitoring rules and paused schedules in Decisions → Monitoring & alerts. Set `SCHEDULER_ENABLED=1` in the host environment and restart; then explicitly enable the schedules you want. The default is off. Use Run once to check one saved schedule and inspect its run history.
5. Integration tokens use `CONSTRAINT_API_TOKEN` in the adapter environment. Store them as secrets, not command-line arguments. They are shown once, hash-stored, scoped, revocable and expire.
6. `OPENROUTER_METADATA_KEY` is optional if the provider endpoints metadata API rejects anonymous retrieval. It is used only for fixed metadata URLs, never for inference and never returned to clients. Inference keys are configured separately.
7. For imported benchmark records, preserve the actual `measurement_observed_at`. Import, archive and human-review timestamps are separate. New service governance rejects imported runs unless explicitly enabled; enabling them does not verify their source, and unknown measurement dates still fail freshness checks.
8. Create cumulative USD rules for the UTC calendar month or rolling 24 hours. Submit individual measured cost events with unique `external_id` values. Unknown/unreported costs remain outside the known sum; do not submit both a summary and its components. Persisted episodes prevent repeated alert spam; observed recovery closes an episode and missing data does not. Inspect worker heartbeat/errors and rule state in Workspace readiness/Monitoring. No email, webhook or paid call is started by rule evaluation.

The free Render trial cannot keep an always-running SQLite scheduler: its instance sleeps and its filesystem is ephemeral. Use a paid instance with persistent disk for durable team records and recurring checks, or run locally on a continuously available machine with backups. These limits were checked against [Render free instances](https://render.com/docs/free) and [persistent disks](https://render.com/docs/disks) on 12 December 2026. Review current charges on Render before enabling a paid plan.

Private storage includes account/job/research/catalog databases. Backups contain private records; protect them and retain the matching key-encryption secret separately. Restart recovery preserves stored schedules and coalesces missed intervals. It does not replay a burst of every missed benchmark.

Only a benchmark schedule's creator can enable or manually run its provider calls, using that creator's private dataset, key and quota. A team owner can pause that schedule. Metadata-only schedules can also be run by the team owner. Switching an existing local installation to `ACCOUNT_MODE=multi` disables legacy `local` schedules and integration tokens; recreate them under the intended authenticated account instead of transferring private credentials implicitly.

### Final V15 checks on your chosen host

- Confirm `/health` is 15.0, guest entry works, private routes remain protected and nested engine worker assets load.
- Confirm the exact source/date/hash for a live catalog and provider route observation; test stale/error behavior.
- Use the author and two distinct invited reviewers to approve and activate a new team service policy. Repeat an approval and verify it does not add a vote; reject, revoke or demote a reviewer and confirm publication becomes invalid. Inspect and deliberately revise any legacy governance.
- Exercise a low-quota free probe with your intended provider key, then inspect real failure/usage results.
- Enable one metadata schedule, restart the process, and inspect preserved history/next-run state.
- Test token scope, expiration/revocation, observation idempotency, cumulative thresholds/recovery and the consumer's refusal of expired/invalid policies. Keep the 60-second expiry visible in the consuming application's telemetry.
- Export an audit checkpoint, verify it, then test backup/restore on a separate private copy. Check `/operations/status` still distinguishes observed configuration from unverified hosting properties.

No remote host was deployed, new inference started, or paid operation performed while preparing this release. The supplied public app and GitHub source were verified as V14; this manual update does not deploy V15. See [VERIFICATION.md](VERIFICATION.md) for the V14 native CI baseline and current V15 fixture coverage. V15 native rendering/worker timing, hosted HTTPS/account behavior, actual disk durability and a deliberately bounded provider smoke test remain checks on the chosen deployment.

## 9. V15 baseline monitoring and ingestion

Use Decisions → Monitoring & alerts to select an actual metric series, capture its immutable reference window and create a drift rule with explicit freshness. Send observation batches or OTLP/HTTP JSON traces through a scoped integration token. V15 stores a receipt atomically; identical event retries are safe, conflicting content under the same ID fails the whole batch. Unknown failed-attempt charges remain unknown.

See `backend/V15-API.md` for exact endpoints and payloads. OTLP support is bounded JSON ingestion, not a complete OpenTelemetry collector or a Prometheus push gateway. The current consumer and scheduler remain single-process. After five consecutive schedule failures, inspect the saved failure and explicitly re-enable only after fixing it. Recovery and acknowledgment are separate states. No outbound email or webhook is configured automatically.

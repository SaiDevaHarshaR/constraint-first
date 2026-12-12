# Start here — Constraint First V13

## Existing installation

1. Stop the server. Back up your private storage and existing environment file.
2. Replace source with this release. Preserve databases, storage path and encryption keys.
3. From the project folder:

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe run.py
```

If this is a new folder, first create `.venv` with `python -m venv .venv` and copy `backend/.env.example` to `backend/.env`. Do not overwrite your existing configuration.

4. Open **http://127.0.0.1:8000/** and hard-refresh. `/health` should report `13.0`.

## Find the new features

- **Select → four-step strip:** Import → Evidence → Validate → Decide.
- **Constraints:** visible cache, batch, retry and load controls; extra quality requirements and measured latency selector.
- **Advanced analysis:** score components, weight sensitivity, uncertainty, gaps, optimized routing and live A/B scenarios.
- **Evidence dialog:** exact identities, source/time/hash, provider observations, reviewed public checkpoint benchmarks and measured profiles.
- **Playground:** bounded timing probe, including failures and P50/P95.
- **Evaluations:** exact recommendation handoff, actual-output import, human/judge review and statistics.
- **Decisions tabs:** Records; Services & approvals; Monitoring & alerts; Integrations.

## Hosted settings

Keep `ACCOUNT_MODE=multi` to allow guest exploration plus protected private accounts. For team records, use persistent storage; the free demo's temporary SQLite files are disposable.

For recurring checks, create and enable a schedule in the app and explicitly set `SCHEDULER_ENABLED=1` on an always-running, single-instance host. It starts off. Integration tokens are created in the app, shown once, expire and can be revoked.

API keys are optional for offline workflows. No provider calls, deployment or recurring schedules were executed while preparing this package. Before inviting users, run the supplied browser checks and verify your actual host and provider connection.

Full details: README, ACCEPTANCE, DEPLOYMENT, METHODOLOGY and VERIFICATION in this folder.

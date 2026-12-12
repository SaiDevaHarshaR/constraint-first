# Persistent team records: optional Render paid deployment

The default `render.yaml` intentionally uses the free tier and `/tmp/constraint-data`. That is not safe storage for team history, account credentials, approval votes, evaluations or production telemetry. Do not accept real customer records there.

A separate **opt-in** `render-persistent.yaml` is supplied. It declares a single Starter web service with a 1 GB disk mounted at `/var/data`; `CONSTRAINT_STORAGE_DIR=/var/data`, `ACCOUNT_MODE=multi` and `SCHEDULER_ENABLED=0` by default. A paid service and disk may incur recurring charges; check current Render pricing and applicable taxes before provisioning. Do not overwrite the existing free service without data migration and a recovery plan.

## Rollout gate

1. Export or backup all data to a private destination and retain your provider key encryption secret securely. Copying SQLite while writes are active can create cross-database inconsistency; pause writes for backup.
2. Create and review the paid Blueprint on a supported authorized account; only then enable disk storage. The free `/tmp` database does not magically migrate to `/var/data`.
3. Restore a verified backup into the mounted persistent directory. Confirm file ownership and permissions and **test restart and redeploy** without data loss.
4. Validate two distinct invited identities, separate memberships, independent approvals, role revocation, audit-hash checks, saved decisions and dataset history.
5. Check browser security (HTTPS, cookies, CSRF/authorization), rate limits, live provider key handling and external pen testing before public customer rollout.
6. Activate monitoring only after storage durability and alert destinations have been configured. A single in-process scheduler is not a distributed high-availability scheduler.
7. Plan independent offsite backups and disaster-recovery testing. A persistent volume alone is not a recovery strategy. Never publish keys or customer evaluation data in GitHub.

SQLite is acceptable for a single-instance pilot with careful backup and locking. Multi-instance SaaS growth needs a migration to a shared transactional database and stronger worker/queue architecture.

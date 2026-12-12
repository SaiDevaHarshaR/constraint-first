# V14 organizational and operational contracts

V14 extends V13 additively. Existing private APIs retain signed-in identity, team roles and owner scoping. Guest calculations/imported-output review remain public frontend workflows. This release adds enforced service governance, actual cumulative-spend rules, audit verification and a bounded routing consumer; it does not certify a deployment or silently start inference.

## 1. Versioned service governance

`POST /services` accepts an optional `governance` object. Omitting it uses:

```json
{
  "decision_approvals": 2,
  "policy_approvals": 2,
  "minimum_cases": 20,
  "maximum_run_age_days": 30,
  "minimum_quality_lower_bound": 80,
  "maximum_quality_interval_width": 25,
  "require_confidence_interval": true,
  "allow_imported_runs": false,
  "maximum_catalog_age_seconds": 86400,
  "max_p95_latency_seconds": null,
  "minimum_latency_samples": 100,
  "dataset_sha256": null
}
```

These are configurable organizational thresholds, not a universal definition of model quality. The minimum case count counts distinct prompt/reference/grading triples. Repeating one task cannot inflate the quality sample count. Different tasks can still be correlated; the application cannot establish representativeness automatically.

`POST /services/{service_id}/governance` appends an immutable revision:

```json
{"requirements": {"decision_approvals": 2, "policy_approvals": 2}, "note": "Updated requirements for this service."}
```

Omitted requirements fields take the new-service defaults. The service owner or team owner can revise them. `GET /services/{service_id}` includes `governance` and `governance_history`. A governance record contains ID, version, content hash, requirements, creator/date, note, `integrity_valid` and `legacy_compatibility`.

Services already present before V14 receive explicitly marked V13 compatibility requirements: one independent reviewer and permissive legacy evidence checks. They are not silently promoted to stronger assurance. Review the displayed legacy badge and append an appropriate governance revision. Existing policy histories and data are retained.

### Publication gates

Each new policy freezes the exact governance ID/hash/requirements as well as its existing decision, benchmark, model pins and human-review revision hashes. A changed governance revision invalidates the old policy for consumption until a replacement policy is reviewed. The old policy remains in history.

Every current independent person's latest vote counts once. Repeated approval clicks do not add votes. An active `rejected` or `needs_changes` vote vetoes publication until that same person revises it or is no longer an eligible reviewer. Authors cannot approve themselves; removed or demoted members stop counting. Decision and policy quorums are calculated separately.

Policy `gates` includes:

- `decision_quorum` / `policy_quorum`: required count, current approved count/authors, objections and validity.
- `evidence_assessment`: recomputed checks and per-model case count, duplicate count, score mean, interval, timing count and measured P95.
- `governance`: current immutable requirements.
- `audit_integrity`: scoped chain validation.
- Existing ownership, complete-run, human-review version, model pin and catalog freshness checks.

The server recomputes evidence from archived cases and current frozen human revisions. Client readiness labels and supplied aggregate statistics do not grant approval. Exact-answer results are regraded from stored answers/reference strings rather than trusting submitted quality scores or correctness flags. Wilson intervals are used for wholly exact data; seeded case-bootstrap intervals describe human/subjective or mixed scores. Subjective agreement is not correctness. No generic significance claim follows from a passing gate.

Live runs use their original server measurement timestamp. Imported or human-derived archives require explicit `measurement_observed_at`; generic archive/import/review `created_at` is never used as proof of measurement freshness. Allowing imported runs is an explicit governance choice; their claims remain unverified. New governance rejects imported runs by default.

An optional P95 gate requires actual archived whole-response timings, the declared minimum number of samples and no missing successful timings. It does not accept static TTFT-plus-speed estimates. It describes this benchmark's response distribution, not an externally measured load SLA. Provider availability and workload representativeness require separate checks.

## 2. Audit integrity and exports

- `GET /audit/verify?team_id=...` verifies every event in that authorized scope, not just the latest page. Returns `valid`, event count, current head, last event ID, checked time, issues and a limitation note.
- Optional `checkpoint_sha256` and `checkpoint_count` compare a previously retained prefix checkpoint, detecting incompatible deletion/replacement as well as content/link corruption.
- `GET /audit/export?team_id=...` returns the full scoped event list, integrity result, content checksum and a checkpoint suitable for independent retention.

SQLite triggers reject ordinary UPDATE/DELETE on decisions, comments, approvals, run archives, human review revisions, service policies/governance, policy reviews and audit events. Changes are appended as revisions. These are application/SQL integrity controls. A database administrator can drop triggers or rebuild a chain; hashes are not digital signatures or an external notarization service. Keep exported checkpoints/backups elsewhere for stronger audit requirements.

## 3. Actual cumulative-spend rules and monitoring episodes

`POST /monitor/rules` adds:

```json
{
  "name": "Observed monthly spend",
  "team_id": "YOUR_TEAM",
  "metric": "cumulative_cost_usd",
  "direction": "above",
  "threshold": 100,
  "period": "calendar_month"
}
```

`period` is `calendar_month` or `rolling_24h`, always UTC. Optional model/source filters apply before summation. This sums **individual submitted cost events in the complete scoped time window**; it is not the old per-call cost average. Unknown reported costs remain unknown. Unreported provider charges, external requests and billing adjustments are outside this ledger. Use unique idempotency IDs and do not ingest both a summary and the same underlying events.

A cumulative rule breaches at or above the specified amount. Source/scale-specific quality/latency/per-call rules keep their existing adjacent disjoint windows. Alert episodes are persisted: remaining above a threshold does not create an inbox message for every observation; an observed recovery gets an audited resolution; a later new breach opens a new episode. Missing data does not clear an existing alert.

- `GET /monitor/status?team_id=...`: enabled/runtime state, last worker heartbeat/error, rules, persisted rule states, schedules, last observation and counts.
- `GET /monitor/alerts?...&include_resolved=true`: optionally includes recovered history. Each row has `state` and optional `resolution`.
- Existing acknowledgement remains separate from recovery: a human acknowledgement does not prove the measurement recovered.

Observation ingestion evaluates rules immediately. When the explicitly enabled scheduler runs, it also reevaluates time windows every minute without inference. Rules and leases survive process restarts. Failed ticks report an error and retry; expired execution leases remain interrupted/unknown, never retroactively marked successful. The alert archive is bounded; a full archive is shown as `capacity_blocked` in rule status instead of quietly pretending it recorded another alert.

## 4. Observable operational readiness

Authenticated `GET /operations/status?team_id=...` returns:

```text
version, checked_at, scope, counts, checks, audit, quota, monitoring,
active_policies, production_certified=false
```

Checks distinguish configured identity, writable storage, verified audit linkage, observed catalog freshness, enabled monitoring and valid published policies. They explicitly leave disk durability, restart/restore, browser/HTTPS/session behavior and actual provider availability unverified until an operator checks them. No secret, database path or provider key is included.

The status is permissioned. A guest cannot read a team's operational state, private history or audit archive. Organization collaboration requires accountable identities; access controls are not removed to make a guest UI appear complete.

## 5. Usable bounded benchmark capacity

Defaults are unchanged: normal accounts get 12 calls/day, existing Pro entitlement 24, global `DAILY_CALL_LIMIT` 40, benchmark run cap 24. Operators can explicitly set:

```dotenv
ACCOUNT_DAILY_CALL_LIMIT=40
BENCHMARK_CALL_LIMIT=40
DAILY_CALL_LIMIT=40
```

The account override accepts 1–1000; the benchmark cap 1–240; the global cap 1–1000 remains authoritative. These example settings permit planning two models × twenty exact cases only when enough remaining quota and provider allowance exist. Judge cases add their judge calls. Raising a cap does not enable paid endpoints, remove per-call reservations or guarantee upstream capacity. No override is enabled by this release.

The calculator's separate default Strict evidence policy asks for thirty quality samples per model, so the forty-call example addresses only the service sample minimum. Two models × thirty exact cases needs all three example caps set to `60`, with enough allowance remaining. Judge calls and a separate hundred-sample latency requirement are additional. Revise either policy deliberately; a cap increase alone does not establish evidence quality.

The default twenty-case strict service gate is intentionally not satisfied by a twelve-call run. Plan evidence collection according to the real quota, or deliberately change governance/limits with the implications recorded. A new preflight refuses a run exceeding the remaining account/workspace allowance **before** starting provider calls. Every attempted call still reserves quota atomically, so a preflight snapshot is not a capacity reservation.

`/health` reports `execution_limits.benchmark_max_calls` for UI planning. Authenticated `/operations/status` exposes the caller's effective quota and remaining calls. Guest daily/network caps remain unchanged.

## 6. Expiring approved policies and a real consumer module

`GET /integration/policies` now returns an `issued_at` and `expires_at` (60-second validity). Existing token scopes, membership revocation, independent reviews, freshness and model pins are still enforced. The adapter refuses absent, invalid, corrupt or expired policy sets before replacing the saved configuration.

`backend/policy_runtime.py` provides:

```python
from policy_runtime import select_route, execute, RetryableModelFailure

selection = select_route(document, service_id, request_id)
result = execute(document, service_id, request_id, transport)
```

The caller supplies the fetched document, service ID, stable nonempty request ID and its own transport callable. The module validates expiry, current gates, content hash, normalized traffic shares and every route/fallback pin. Stable SHA-256 buckets implement the approved shares; small request batches need not match the percentages exactly. Only an explicit `RetryableModelFailure` triggers one pinned fallback, and expiry is checked again before that call. Authentication/content failures do not silently trigger another model. Every attempt can incur cost and must be recorded by the consumer.

This is opt-in application code. Importing the module, publishing a policy or downloading it does not call a provider, install a proxy, switch traffic, send messages or configure another company's feature-flag service. The host application must refresh policies and integrate its real transport/telemetry. JSON observation ingestion, Prometheus scrape and the adapter remain usable integration boundaries.

## 7. Verification

`test_governance_v14.py` exercises independent quorum/veto/revocation, server-derived evidence, misleading import timestamps, exact-score fabrication, repeated-case inflation, P95 sample counts, immutable revisions, audit tamper/checkpoints, actual cumulative spend/unknown costs/idempotency, alert recovery, expired leases, quota preflight and runtime routing failure behavior. Existing V13 backend suites remain regression gates. All external provider responses are fixtures/mocks; no live model call, paid fallback or deployment occurred.

Run from the project root:

```sh
python -m unittest discover -s backend -p 'test_*.py' -v
python -m compileall -q backend
python backend/integration_adapter.py --help
```

A single process, durable private storage, backups and explicit scheduler enablement remain deployment requirements. Horizontal scaling, external signed audit custody, managed identity/SSO and a distributed queue are not claimed by these SQLite controls.

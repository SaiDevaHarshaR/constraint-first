# V13 backend contracts

These routes extend the existing same-origin FastAPI application. Private routes retain account/session authentication (or explicitly configured local operator mode). Team access is checked on every request. No route below executes paid inference. Provider metadata is an observation, not a production guarantee.

## Provider evidence and freshness

- `GET /models/evidence?model_id=author/slug&refresh=false` — public, fixed OpenRouter metadata destination. Returns `{model_id, source_url, observed_at, raw_response_sha256, content_sha256, version, stale, freshness, endpoints, benchmark_evidence, warnings}`. Each endpoint retains its own identity, `provider_name`, `tag`, `quantization`, `region`, `data_residency`, `raw_pricing`, USD price fields, context limits, `ttft_seconds` and `throughput_tokens_per_second` percentile dictionaries, uptime and source/hash fields. Absent metrics stay `null`; p95 is never interpolated from p90/p99. Aggregate throughput includes first-token time and is **not** decode speed. Region/residency remain unknown unless explicitly supplied. Endpoint observations never silently fill calculator quality/latency.
- `POST /models/refresh` — authenticated refresh; returns the normal catalog envelope including freshness. Refresh requests share a cooldown and cache lock.
- `GET /models/freshness` — public, no outbound request; current observed catalog age, policy, freshness and scheduler state. `/health` also includes `catalog_freshness`.
- `POST /models/check-pins` — authenticated `{pins:[{model_id,catalog_version,catalog_sha256}], max_age_seconds?:86400}`; returns `{valid, checks, checked_at}`. Every pin is checked against the current successfully observed catalog, existence, explicit expiration and age. An absent listing is not claimed to be deprecated.

Optional `OPENROUTER_METADATA_KEY` is a server secret for the documented metadata endpoint if anonymous metadata access is rejected. It is never returned or used for inference. Per-account inference keys are not used to populate a shared public metadata cache.

## Services and approved pull policies

- `GET /services?team_id=...` → `{services}`.
- `POST /services` → `{name,team_id,owner_user_id?}` creates a team service. Owner must be an existing team owner/editor. Team owner can create for another eligible member; editors create for themselves.
- `GET /services/{id}` → service, immutable policies, active-policy identifier.
- `POST /services/{id}/owner` → `{owner_user_id}`; team owner assigns an existing owner/editor. Ownership changes are audited. Removed service owners invalidate publication gates until reassigned.
- `POST /services/{id}/policies` → `{decision_id,run_id,model_pins:[{model_id,catalog_version,catalog_sha256}],policy:{mode:"single"|"hybrid",routes:[{model_id,traffic_share}],fallback_model_id?:null},notes?:""}` creates an immutable policy revision. Shares sum to one; every routed/fallback model must be pinned. Decision and benchmark must belong to the same team. Snapshot model pins and benchmark catalog evidence must agree.
- `POST /services/{id}/policies/{policy_id}/review` → `{status:"approved"|"rejected"|"needs_changes",note}`. Only a current team owner/reviewer other than the policy author can approve.
- `POST /services/{id}/policies/{policy_id}/activate` → `{}`. Service owner or team owner only. Requires current independent approval of both exact decision and exact policy, an intact completed run, matching fresh model pins and eligible current reviewers. Failure gives structured unmet gates; old active policy is retained.
- `POST /services/{id}/deactivate` → `{note}`. Stops publishing an active policy. This does not switch an external application's traffic.

Activation publishes a versioned pull configuration, not an inference proxy. Downstream services must consume and enforce it. Model IDs/catalog hashes pin observed metadata, not immutable vendor weights. A later change makes the published policy's validity check fail; it never silently selects a replacement. Human-graded runs may qualify when every response has a frozen rating; grade revision IDs and a checksum are bound into the policy, and later grade edits require a new policy revision.

## Monitoring

- `GET /monitor/rules?team_id=...` → `{rules}`.
- `POST /monitor/rules` → `{team_id?:null,name,model_id?:null,source?:null,quality_scale?:null,metric:"quality"|"latency_seconds"|"cost_usd",direction:"increase_percent"|"decrease_points"|"above"|"below",threshold,minimum_samples?:4,window_size?:20,enabled?:true}`. Quality rules require a named scale; data remains grouped by source/model/scale.
- `POST /monitor/rules/{id}/enabled` → `{enabled}`.
- `GET /monitor/alerts?team_id=...&include_acknowledged=false` → `{alerts}`.
- `POST /monitor/alerts/{id}/ack` → `{note}`. Acknowledgement is audited. Alerts are descriptive threshold crossings, not causal drift diagnoses; there is no hidden email/webhook sending.
- Existing `POST /monitor/observations` and authenticated integration ingestion evaluate enabled rules after accepted data.
- `GET /monitor/schedules?team_id=...` → `{schedules,runtime_enabled}`.
- `POST /monitor/schedules` → `{team_id?:null,name,kind:"catalog_refresh"|"benchmark",interval_minutes:15..10080,enabled?:false,payload:{...}}`. Metadata payload is `{model_ids?:[]}` (maximum 12 provider-evidence fetches). Benchmark payload is the existing `BenchmarkRequest`; dataset and team are frozen, and existing 24-call/free-only/quota rules remain. Creation validates without provider inference.
- `POST /monitor/schedules/{id}/enabled` → `{enabled}`; `POST /monitor/schedules/{id}/run` starts one explicitly requested run and returns HTTP 202 `{schedule_id,run_id,status,poll_url}`. `GET /monitor/schedules/{id}/runs` returns the last 100 persisted execution records, including safe error/result summaries.
- Schedules persist in SQLite. Background execution also requires operator `SCHEDULER_ENABLED=1` (default off), one service instance and durable disk. Stored next-run times, leases, failures and run records survive restarts; missed intervals coalesce rather than burst. Removed members cannot continue scheduled work. Metadata polling uses fixed URLs only. Scheduled benchmarks record measurements in the same scope.

Only a benchmark schedule's creator can enable or manually run it, because it uses that account's private dataset, key and quota. A team owner may pause it and read the shared run records. Metadata-only checks can also be run by the team owner. Legacy `local` schedules/tokens are disabled after switching to multi-account mode; recreate them under an authenticated account. Decision snapshots accept up to 6 MB of canonical UTF-8 JSON inside a 6.5 MB request envelope; run/dataset limits are unchanged.

## Scoped integration tokens and pull APIs

- `GET /integrations/tokens?team_id=...` → metadata only.
- `POST /integrations/tokens` → `{name,team_id?:null,scopes:["policies:read"|"metrics:read"|"observations:write"],expires_in_days:1..90}`; returns token secret **once** plus metadata. Only a hash is stored. Team owner/editor may create tokens; tokens retain issuer and workspace scope. Revoking membership also disables tokens.
- `POST /integrations/tokens/{id}/revoke` → `{}`. Issuer or team owner only.
- `GET /integration/policies` with `Authorization: Bearer <token>` and `policies:read` → active policies in that token's team plus current validity gates. No browser cookie fallback on integration routes.
- `GET /integration/metrics` with `metrics:read` → Prometheus text for stored observation counts, open alerts, policy state and scheduler state. No prompt/model-answer content is exported.
- `POST /integration/observations` with `observations:write` → `{observations:[{model_id,source,observed_at?,quality?,quality_scale?,latency_seconds?,cost_usd?,external_id?}]}` (1–100). Workspace is derived from the token, never a client-supplied tenant.

The bundled adapter CLI supports policy download, Prometheus scrape and JSON observation ingestion. Integration tokens cannot sign in, change keys, approve policies, run inference, or access unrelated datasets. Safe pull APIs are provided instead of arbitrary outbound webhook URLs. All changes remain visible in the existing scope audit log.

```sh
# Store the scoped secret in CONSTRAINT_API_TOKEN without committing it.
python backend/integration_adapter.py --base-url https://your-host.example policies --output approved-policy.json
python backend/integration_adapter.py --base-url https://your-host.example metrics
python backend/integration_adapter.py --base-url https://your-host.example ingest --file observations.json
```

An observation import is `{"observations":[{"model_id":"provider/model","source":"support-prod-v1","latency_seconds":1.4,"external_id":"request-unique-id"}]}` with real measured values. Integration sources and idempotency IDs are namespaced by token ID. The adapter refuses to overwrite a policy file when any published policy is invalid or none are available; exit code 3 asks the consuming application to fail closed. It does not provide a runtime routing proxy or an OpenTelemetry collector. Prometheus text and the documented JSON ingestion contract are the implemented integration formats.

## Installation, persistence and validation

No new Python packages were added beyond the existing pinned requirements. Use the normal `python run.py` single-process server. Tables are created additively in the existing `catalog.sqlite3` and `research.sqlite3`; `backend/backup.py` already includes both databases. Keep `CONSTRAINT_STORAGE_DIR` on durable storage and back it up before upgrading. No database is deleted or reset by this release. A server restart does not erase enabled schedules, rule history, token hashes or policy records.

Set `SCHEDULER_ENABLED=1` in the server environment and restart only when recurring work is intended; enabling a schedule remains a second explicit step. An asleep or stopped host cannot execute due work. After restart, overdue intervals coalesce and stale leases are marked as interrupted; an interrupted upstream request may have completed. This is a bounded single-instance scheduler, not a distributed exactly-once job system. Benchmark schedules keep the existing per-account/global request caps and use only the existing free-ID inference gateway. The public metadata key is optional and separate from inference credentials.

```sh
python -m unittest discover -s backend -p 'test_*.py' -v
python -m compileall -q backend
python backend/integration_adapter.py --help
```

The release test run passed **103 backend tests**, including **24 new provider/operations/identity boundary tests** and the six bounded-measurement tests. All inference and provider HTTP tests used fixtures or mocked transports. No live model call, notification or deployment was performed for verification. The suite covers independent approvals, stale/changed/expired pins, human-grade revision freezing, cross-team access, token hashing/scopes/revocation, creator-only scheduled inference, dataset binding, alert isolation, lease recovery, large snapshot limits and static/private file boundaries.

### Primary provider references

- [Endpoint response schema](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model): exact provider endpoint rates, identities and reported percentile fields.
- [Models API schema](https://openrouter.ai/docs/guides/overview/models): catalog prices, named benchmark fields and conditional pricing metadata.
- [Latency and performance definitions](https://openrouter.ai/docs/guides/best-practices/latency-and-performance): provider throughput includes first-token time. Aggregate endpoint distributions are not pure decoding speeds or your workload's end-to-end latency.

Unknown residency, region, license, safety, capacity, confidence intervals or provider sample sizes remain unknown. Private approvals record accountable human decisions; they do not certify model safety, causality, regulatory compliance or unchanged vendor weights. Imported runs remain labeled as imported. Live response records now preserve upstream provider/fingerprint fields when reported; benchmark summaries explicitly show mixed or unknown providers instead of inferring a serving provider from the model author.

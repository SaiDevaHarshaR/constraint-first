# V15 — public evidence, telemetry and recovery

This release makes the existing operational paths executable and testable. It does not turn caller-submitted telemetry into independently verified evidence, install an external collector, or start inference jobs on upgrade. Server attribution still requires an account; team writes require an owner/editor. Guest calculator and local analysis remain available.

## API additions

The existing operations router registers the operational routes. The new public evidence route is declared in `main.py` and uses the pinned `PyYAML` requirement.

| Route | Purpose and response |
| --- | --- |
| `GET /monitor/series?team_id=…` | Exact stored series: `{series, truncated, limit:1000, note}`. Each entry has `model_id`, `source`, `quality_scale`, and per-metric `{n,mean,last_observed_at}`. |
| `POST /monitor/baselines` | Capture an immutable reference from existing observations. Returns the baseline, hash, actor, timestamp and frozen samples; HTTP 201. |
| `GET /monitor/baselines?team_id=…` | `{baselines:[…]}` for the current authorized workspace. |
| `POST /monitor/evaluate?team_id=…` | Re-evaluate stored observations, without inference. Returns `{new_alert_ids,status}`. Team owner/editor required. |
| `GET /integrations/receipts?team_id=…` | Last 100 successful batch receipts in the authorized workspace. Returns `{receipts,limit:100,note}`. |
| `POST /integration/otlp/v1/traces` | Bounded OTLP/HTTP JSON trace-to-observation adapter. Requires a scoped integration bearer token with `observations:write`. |

Omit `team_id` for the current account's private workspace. A token's workspace is fixed when the token is created; callers cannot select another workspace in a telemetry payload.

## Captured-reference drift monitoring

First collect measurements, then select an exact `source` and `model_id` from `/monitor/series`. A quality reference additionally requires its exact named `quality_scale`. Sources from integration tokens are namespaced, so copy the returned source instead of assuming it equals the original application label.

Example capture body:

```json
{
  "name": "Support service reference",
  "team_id": null,
  "model_id": "provider/exact-model-id",
  "source": "integration:TOKEN_ID:otlp:support-service",
  "metric": "quality",
  "quality_scale": "support-set-v3",
  "sample_size": 20
}
```

`sample_size` is an integer from 4–100, default 20. Fewer available usable samples returns HTTP 409. Each workspace can retain 100 reference windows. The response contains `id`, `owner`, `team_id`, `name`, `created_at`, `content_sha256`, `integrity_valid`, and `evidence`. Evidence contains the source/model/metric, sample count, mean, actual observation dates and frozen `{id,observed_at,value}` samples. Quality scale is used only for quality; latency/cost references use the model and source.

Create a rule with existing `POST /monitor/rules`:

```json
{
  "name": "Quality regression",
  "team_id": null,
  "metric": "quality",
  "quality_scale": "support-set-v3",
  "direction": "decrease_points",
  "threshold": 5,
  "baseline_id": "CAPTURED_BASELINE_ID",
  "minimum_samples": 20,
  "window_size": 20,
  "max_observation_age_minutes": 1440,
  "enabled": true
}
```

The server freezes the reference hash into the rule, validates its scope and content, and fills its model/source. Conflicting supplied identifiers are rejected. Only measurements strictly later than the reference's final observation are compared; reference samples cannot also be recent samples. The recent window must hold at least `minimum_samples`.

New rules default to a 1,440-minute maximum age for the latest observed sample; the supported range is 1–525,600 minutes, or explicit `null` for no age limit. Previously stored rules retain their existing behavior. Insufficient samples, stale observations and an undefined percentage change from zero cannot claim recovery of an active alert. These are descriptive mean comparisons, not significance tests or workload-equivalence guarantees.

Rules without a captured baseline retain rolling comparison. Their query now selects each matching model/source/scale before choosing its recent windows. A busy unrelated series can no longer hide a quieter model through a shared global tail limit. Rules matching more than 1,000 series stop with `capacity_blocked`; narrow the filters instead of accepting truncated results.

## Atomic telemetry and retry semantics

`POST /integration/observations` keeps its existing `{observations:[…]}` input and HTTP 201 response. It now validates and commits the entire batch, event ledger, receipt and audit event in one transaction. Up to 100 observations are accepted per batch. The account observation and receipt archives are each capped at 20,000.

Stable `external_id` values are idempotent **within the same token**. The canonical payload normalizes numeric values and UTC timestamps; JSON key order and batch row order do not change its digest. Reusing an external ID with different metric content returns HTTP 409 and rolls back the whole batch. A rotated token has a different namespace. Without stable IDs, a repeated submission can create repeated cost events.

Success adds `created`, `duplicates`, `receipt_id`, `batch_sha256`, `atomic:true`, `results`, `source_prefix`, and `new_alert_ids`. A post-commit rule-evaluation error returns a successful receipt plus `monitoring_warning`, so a saved charge never becomes an ambiguous failed ingestion. Use Evaluate now, or the explicitly enabled worker, to retry rule evaluation.

Receipts retain normalized observation IDs/counts and source metadata. They contain no raw prompts, responses, credentials or arbitrary trace attributes. They confirm storage, not provider authenticity. Observations, receipts, event ledger entries and reference windows reject ordinary SQL update/delete; a database administrator who changes the database or schema remains outside that guarantee.

## Bounded OTLP trace import

This is a JSON-only adapter, **not a complete OpenTelemetry collector**. It supports uncompressed `application/json`, a maximum 256 KiB request, and at most 100 total spans. Protobuf, gRPC, gzip, metrics and logs are not supported by this endpoint.

The accepted shape is `resourceSpans[].resource.attributes` and `resourceSpans[].scopeSpans[].spans[]`. Typed attribute values use `stringValue`, `doubleValue`, or `intValue` as applicable.

| Input | Stored interpretation |
| --- | --- |
| `gen_ai.response.model`, otherwise `gen_ai.request.model` | Exact model identifier. |
| `constraint.source`, otherwise `service.name` | Named source, prefixed with `otlp:` and the integration token namespace. |
| Span start/end nanoseconds | End timestamp is observation time; successful response duration is `(end-start)/1e9`. |
| `constraint.cost.usd` | Custom nonnegative measured cost field. Missing cost remains unknown; no price is inferred from token counts. |
| `constraint.quality.score` and `constraint.quality.scale` | Custom 0–100 score and required named evaluation scale. These remain caller claims. |
| `traceId` + `spanId` | Stable idempotency identifier; nonzero 32/16 hexadecimal characters required. |
| Integer `status.code = 2` | Failed attempt. Duration and quality do not become successful response samples. Actual supplied cost is retained; missing cost remains unknown ledger coverage. |

The `constraint.*` attributes above are application-specific conventions. Span names, events, links and non-allowlisted attributes are discarded. Redact prompts and other sensitive attributes at the exporter before transmission as well; server-side non-retention does not prevent their arrival at the endpoint.

Invalid recognized spans reject the whole batch before any write. Non-model spans are skipped and reported using OTLP JSON `partialSuccess`; full success returns `{}`. Receipt metadata is in `X-Constraint-Receipt`, `X-Constraint-Created`, and `X-Constraint-Duplicates` headers. Do not retry a successful partial response. Timestamp order, finite numeric fields, named quality scales and future dates are validated.

Wire-format reference: [OpenTelemetry Protocol specification](https://opentelemetry.io/docs/specs/otlp/).

## Operator-run adapter and policy consumption

Set `CONSTRAINT_API_TOKEN` in the operator environment; do not put secrets on the command line. Run explicitly:

```sh
python backend/integration_adapter.py --base-url https://YOUR-HOST --retries 2 otlp --file spans.json
python backend/integration_adapter.py --base-url https://YOUR-HOST --retries 2 ingest --file observations.json
python backend/integration_adapter.py --base-url https://YOUR-HOST policies --output policy.json
```

The adapter retries reads, validated OTLP IDs, and observation batches whose every row has an external ID. Retries are bounded to 0–3, default 2. Transport errors and HTTP 408/429/502/503/504 may retry; auth, validation and conflict errors do not. A `Retry-After` longer than 30 seconds stops this invocation instead of retrying early. Keep the original input file for a later explicit attempt. This is not a background outbox or an automatic traffic switch.

The existing policy consumer still validates current approvals, model pins, hashes and the 60-second policy expiry. The consuming application must explicitly invoke and enforce it. A revoked reviewer or failed current gate prevents a fresh policy from authorizing transport. A previously fetched document can remain usable only until its short expiry; revocation is not a remote interrupt of an already executing request.

## Monitoring health, costs and scheduler recovery

`GET /monitor/status` adds captured baselines, stale-group counts and schedule `reliability`. Reliability reports `consecutive_failures`, `backoff_seconds`, `last_success_at`, `failure_alert_id`, `paused_after_failures`, and `maximum_consecutive_failures:5`. Catalog watchers also expose their persisted baseline observation time.

Scheduled failures persist exponential backoff between runs, one alert per failure episode, and automatic pause after five consecutive failures. A successful manual run records recovery without silently enabling recurrence. Explicit Enable resets the failure streak; it does not claim the underlying problem has recovered. Retry state and the watched-model catalog baseline survive a process restart **only if the database survives**. Catalog price-change alerts report before/after values and computable percentages and deduplicate the same transition across retries. Missing listings are not labeled confirmed deprecations.

`SCHEDULER_ENABLED=0` remains the default. This release does not raise inference quotas or enable schedules on boot. Continuous checks require an explicitly enabled worker and an always-running durable host. The current free Render `/tmp` configuration remains disposable; a backup or durable storage is required for retained history. Alerts are in-app and exposed to pull integrations, not sent as email/chat notifications.

Prometheus now distinguishes active alerts from recovered alerts and queries complete scoped series. It exposes `constraint_monthly_known_cost_usd`, `constraint_monthly_unknown_cost_observations`, `constraint_ingestion_receipts`, and `constraint_metrics_series_truncated`. No known charge produces `NaN`, not a false zero. Cumulative rules sum submitted event costs in their UTC calendar-month or rolling-24-hour window. Unknown/unreported charges mean this is a lower bound, not the provider's complete bill. Avoid sending both aggregated billing summaries and their underlying events.

## Upgrade and verification

Schema changes are additive. Make a database backup before upgrading; preserve the matching code when restoring. New immutable-table triggers also protect observations. Do not assume an older binary can safely operate on a newer schema after a partial source-only rollback.

Focused regression command:

```sh
python -m unittest discover -s backend -p test_operations_v15.py -v
```

It covers atomic rollback, scoped idempotency, sensitive-field exclusion, transport bounds, stale/reference handling, quiet-series drift, known/unknown cumulative costs, restart-persistent backoff, price-transition deduplication and an end-to-end two-reviewer policy → mocked transport → telemetry receipt → spend alert → reviewer-revocation flow. Provider and transport activity are mocked; these tests establish application behavior, not a live provider SLA or successful production deployment. The release verification directory records the exact executed results.

## Public benchmark source

`GET /evidence/public` is guest-readable and initially returns the bundled or last cached Aider snapshot without inference or an upstream fetch. Optional `model_id` filters by exact reviewed catalog ID; unknown IDs return an empty record list, never another family score. Optional `refresh=true` fetches only the fixed primary source URL, with a 60-second cooldown, 20-second timeout, 2 MB byte limit and no redirects. The newest 20 successful snapshots can be retained in `public-evidence.sqlite3`; an unsuccessful refresh retains the prior original timestamps.

The response includes `schema`, `source`, `snapshot`, `records`, `coverage` and `warnings`. `snapshot` separates retrieval time, source revision, raw content hash, source update time and freshness. Records preserve original run dates, setup, integer counts, score, explicit catalog mapping, normalized record hash and conditional interval origin. The bundled snapshot contains 69 configurations; source counts can change on refresh. The UI has a static fallback in `data/aider-evidence.json` for offline inspection.

A returned record does not attest to a current endpoint or its workload speed. Attachment updates only its named coding scale and leaves verification flags false. No bearer credential, user prompt or API key is included in this response.

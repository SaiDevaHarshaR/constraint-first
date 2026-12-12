# V12 research and review API

All private routes use the existing session cookie and workspace owner checks. Hosted anonymous visitors can read the catalog and, only when explicitly enabled, run the bounded guest generation endpoint. Team membership never grants access to another user's personal datasets or provider key.

## Evidence and catalog

`GET /models` returns the actual fetched public OpenRouter names and prices; it does not generate names or assert availability. Metadata includes source URL, observation time, exact response-byte SHA-256, successful snapshot ID, currency, and persistence warnings. Each card includes raw pricing, raw upstream benchmark data, a provider record hash, observed version and lifecycle fields. Unknown regional terms, license, safety, rate limits and quality remain unknown. A response-byte checksum is not certification by a provider.

`GET /models/history?model_id=...` returns up to 50 observed card versions, last-seen time and whether it was in the latest successful catalog. Disappearance means **not seen**, not confirmed deprecation. An upstream expiration date is retained verbatim. `GET /models/snapshots` returns the latest 100 observation manifests. Failed refreshes do not receive a new observation timestamp.

Pricing source schema: <https://openrouter.ai/docs/guides/overview/models>. Cache rates, request fees and conditional overrides are retained. The calculator must model or explicitly override conditional tiers before treating the estimate as complete.

## Datasets, runs and grading

`POST /datasets` accepts `{name,cases:[{prompt,reference,grading}]}`. Grading is `exact`, `judge` or `human`. It creates an immutable dataset with ID, lineage ID, parent ID, version, content hash and creation time. Up to 2,000 short cases can be stored within the 2 MB request limit; a live benchmark still has a **24-call maximum**. Large imported datasets are useful for external evaluations and manual grading, not unbounded hosted inference.

`POST /datasets/{id}/versions` accepts the same body and creates a child; no previous cases are overwritten. `GET /datasets/{id}/versions` lists accessible revisions. Branches can share a version number, so use IDs and hashes, not a version number alone, as identity.

`GET /datasets/{id}/export?format=jsonl` returns generic harness rows. `format=promptfoo` returns configuration-shaped JSON with an empty providers array for the user to configure. Review assertion semantics before running externally: this app's exact grading normalizes whitespace; Promptfoo `equals` is not claimed identical.

`POST /jobs` benchmark/evaluate payloads accept optional `judge_model_ids` (1–3 distinct fixed `:free` IDs). The free router is excluded from an explicitly selected ensemble. All requested judges must return valid scores for an ensemble mean; partial scores remain visible without assigning a composite. Each judge's resolved ID, rationale, usage and score are retained. The score range is disagreement, **not** a confidence interval or proof of independence.

Completed benchmarks save an immutable private run containing prompts, references, generated answers and metadata. The result contains `run_id`, except when it explicitly returns `archive_warning`. `GET /runs` lists personal run metadata; `?team_id=...` lists a team. `POST /runs` accepts `{result,team_id:null,source:"imported"}`. Imported evidence is labeled imported, not server-verified. Each result needs `cases` and per-case `results` with distinct `requested_model` identifiers. Private run and decision snapshots have a 1.5 MB content limit. Larger archives remain local exports.

`GET /runs/{id}` returns the archive. `POST /runs/{id}/reviews` accepts `{case_index,model_id,score,label,note,expected_revision}`; `score` is 0–100, `label` is `pass`, `fail` or null. Ratings are append-only by the current account. Set `expected_revision` to the latest revision for that rater/response (0 initially). Stale revisions return HTTP 409. `GET /runs/{id}/reviews` includes `current_rater_id`, all review revisions, paired rater agreement and judge-versus-human deviations.

`GET /runs/{id}/statistics` provides:

- Successful-case exact accuracy with Wilson 95% intervals; failed generations remain visible in completion counts.
- Seeded percentile bootstrap intervals (2,000 resamples, seed 417) for means and paired score differences. Resampling unit is the test case. Fewer than two observations return no bootstrap interval. Small, correlated or unrepresentative sets cannot establish population performance.
- Pairwise wins, losses, ties and half-credit-for-ties win rate on **common successfully graded cases**; missing values are never zeros.
- Two-sided exact McNemar/binomial discordance p-values for paired exact cases, with Holm correction across available exact pairs. No significance claim is made for subjective judge means.
- Cohen's kappa for two distinct account raters with at least two common binary labels. Constant-label agreement can have undefined kappa. Human ratings are references for calibration, not automatic ground truth.

Observed latency is stored separately: mean/p50/p95 wall time, sample size, reported token distributions, dataset hash, timestamp and collection conditions. Candidate calls share a semaphore capped at two; case batches run serially. This is not a concurrency load test. Completion usage may include reasoning tokens; wall-time throughput is **never** renamed to decoding speed. A frontend may apply a measured mean only with explicit acceptance of the recorded workload scope, without extrapolation.

## Teams and decisions

`POST /teams {name}` creates a team. `GET /teams` and `GET /teams/{id}` return memberships. A team owner can set a registered member through `POST /teams/{id}/members {username,role}` or remove them with `/members/remove {user_id}`. Roles are `editor`, `reviewer` and `viewer`; the creator remains owner. There is no public invitation or owner-transfer endpoint.

| Action | Owner | Editor | Reviewer | Viewer |
|---|---|---|---|---|
| Read team decisions/runs | Yes | Yes | Yes | Yes |
| Create decisions or import runs | Yes | Yes | No | No |
| Comment / grade responses | Yes | Yes | Yes | No |
| Approve another author's decision | Yes | No | Yes | No |
| Manage membership | Yes | No | No | No |

`POST /decisions {title,service,team_id,parent_id,snapshot}` creates an immutable artifact. `parent_id` creates a revision in the same workspace. `GET /decisions` lists personal artifacts, or use `?team_id=...`. `GET /decisions/{id}` returns the full evidence snapshot, checksum, comments and approvals. Credentials in structured fields are rejected.

`POST /decisions/{id}/comments {text,model_id:null}` adds a discussion note. `/approvals {status,note}` accepts `approved`, `rejected` or `needs_changes`. Authors cannot approve their own artifact. Approval applies only to this exact version; it does not transfer to a later revision. Removed team members lose access immediately.

`GET /audit?team_id=...` returns append-only application events with a hash chain. The API has no edit operation for an existing decision or event. This is not a cryptographic signature or tamper-proof regulatory ledger: a database administrator can alter records. Use externally retained signed archives when that level of governance is required.

## Keys, spend and optional guest trials

`GET /account/provider-key` returns masked status. `POST /account/provider-key {key,monthly_alert_usd}` encrypts the account's OpenRouter key using Fernet and the operator's `PROVIDER_KEY_ENCRYPTION_KEY`. Without a valid server encryption key, saving fails closed. Raw provider keys are never returned, stored in exported workspaces, or copied to audit logs. `POST /account/provider-key/remove` deletes the saved copy; revoke at OpenRouter separately if necessary. Personal keys remain subject to free-only IDs, provider maximum price guards, and daily call limits.

`GET /account/spend` reports observed usage for the current UTC month, unknown-cost attempts, per-model totals and an alert when reported spend exceeds the chosen threshold. Transport failures and missing usage are recorded as unknown. Provider billing and activity outside this app can differ. This alert is not a hard financial spending cap.

Anonymous live generation is **off by default**. With `ACCOUNT_MODE=multi`, a server `OPENROUTER_API_KEY`, and `GUEST_LIVE_ENABLED=1`, `/health` advertises its limits. `POST /guest/compare` accepts up to two confirmed current free endpoints, at most 1,500 prompt characters, and 64–512 output tokens. It does not allow judges, streaming jobs, private archives, user keys or any account endpoint. It allows three provider calls per network/day and ten guest calls globally/day, inside the normal global call cap. Counts include failed requests. Quota identity is a persisted HMAC of the server-observed connection address; the app does not trust forwarded header values itself. A shared proxy can group visitors, so configure server proxy trust carefully. No anonymous inference is run automatically.

## Monitoring and scheduling

`POST /monitor/observations` accepts `{model_id,source,observed_at,quality,quality_scale,latency_seconds,cost_usd,external_id,team_id}`. At least one metric is required; quality needs a scale. Timestamps need a timezone and cannot assert a future measurement. Use stable `external_id` for idempotent ingestion. Imported measurements are identified by their submitted source and are not independently verified.

`GET /monitor/report?team_id=...` groups observations by model, quality scale and source. It compares disjoint earliest/latest windows of up to 20 observations, requiring at least four total observations. Alerts use a drop greater than five quality points or an increase greater than 20% in cost or latency. These are descriptive review triggers, not statistical drift proofs. Workload or provider changes can explain them. No inference or polling occurs when reading a report.

For a trusted server operator, plan a monitoring run without making provider calls:

```bash
python backend/monitor_cli.py --username alice --dataset-id YOUR_DATASET_ID --model vendor/fixed-model:free
```

Add `--run` to execute once. Add `--judge vendor/fixed-judge:free` for a fixed judge, or use an exact-match dataset. `--team-id` submits observations to an accessible team. A cron entry or Windows Task Scheduler action can invoke the same command periodically; this release does not install schedules or background workers automatically. Each invocation honors the 24-call run limit and daily caps. The CLI requires trusted server filesystem access and never exposes an impersonation HTTP endpoint. Avoid overlapping scheduled jobs with interactive runs; the in-memory job manager is per process.

## Storage and deployment limits

New data files are `catalog.sqlite3`, `research.sqlite3` and `provider_keys.sqlite3`, alongside existing account/dataset/quota/pricing stores. `backup.py` covers all seven. Keep the encryption secret separately backed up; losing it makes saved provider keys unreadable. Each SQLite file is backed up consistently, but a multi-file online backup is not one cross-database transaction. Use a maintenance window for a coordinated restore point.

Use one application instance on durable storage for this beta. Free ephemeral hosting is not durable team storage. Multi-instance scheduling, PostgreSQL migrations, managed KMS, organization SSO, signed regulatory approvals and independent security/load audits are outside the guarantees of this implementation.

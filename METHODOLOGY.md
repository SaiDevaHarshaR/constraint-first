# Constraint First: decision methodology

**Engine 14.0.0 · Artifact schema 1 · Research-methods note, not a peer-reviewed paper**

Constraint First estimates which supplied model candidates satisfy a workload's hard limits, then ranks the eligible candidates by stated preferences. It cannot establish production accuracy, availability or an SLA from a catalog listing.

## 1. Data and provenance

The default workspace is empty. The public catalog comes from the [OpenRouter models API](https://openrouter.ai/api/v1/models), with the exact upstream IDs and names. A listing is evidence that the registry reported those fields at the observation time; it is not independent verification of a model's identity, license, quality or availability. The application never replaces missing real quality or speed with fictional values.

Each fetched listing records the source URL, observation timestamp, provider-record hash, catalog snapshot identity and observed card version. `observed_at` is when this application retrieved the record, not necessarily when the provider last changed its price. Successful refreshes record changed versions. Absence from a later snapshot is not proof of retirement. Explicit provider retirement/expiry status excludes a candidate; an announced future expiry is a warning. A frozen decision uses its stored lifecycle status rather than the reader's clock.

The four opt-in practice candidates—Atlas, Nova, Arc and Sage—are invented arithmetic fixtures. Their quality scores, speed and prices have no public benchmark, sample size, measurement date or confidence interval. Assigning them statistical provenance would be misleading.

### Quality

Every supplied score has a type, scale/dataset version, source, method, date and optional sample count/interval. Evidence types distinguish estimates, public benchmark claims, exact-match tests, judge assessments and human grading. Imported or manually entered claims are not independently verified by the application.

Choose one ranking dimension: overall, reasoning, coding, instruction-following, safety or a supplied named axis. Additional hard minima can require several dimensions simultaneously, each with its own exact scale. A missing dimension or scale mismatch blocks eligibility; a weight does not override it. Scores on different dimensions or benchmark scales are not averaged or silently compared. Multiple real candidates with missing or incompatible scale identifiers cannot rank together until a common scale is selected. A 92/100 judge rubric score is not 92% task accuracy; an arena Elo is not directly a 0–100 score. Import the metric with its actual method rather than inventing a conversion.

### V15 primary public benchmark library

The [Aider polyglot leaderboard](https://aider.chat/docs/leaderboards/) provides historical model-plus-tool coding runs. V15 bundles 69 original configurations, with 33 reviewed single-model runs mapped to 26 exact catalog IDs. Each entry preserves its original date, edit/reasoning setup, integer counts, raw source and normalized record hashes. The raw source, pinned revision and Apache license are included. A daily freshness marker describes retrieval age only; refreshing does not make an old run current.

For 63 rows whose reported full 225-case counts reproduce the published percentage, V15 computes a 95% Wilson interval and labels its origin. This calculation assumes independent Bernoulli case outcomes on that selected test set. It is not publisher-reported uncertainty, repeated-run variability, general coding accuracy or workload transfer confidence. Partial/inconsistent rows retain their score and explicit gaps without an invented interval. The [benchmark construction](https://aider.chat/2024/12/21/polyglot.html) selected difficult exercises; these are not a random sample of a customer's production tasks.

Exact catalog mapping is an explicit reviewed relationship, not provider attestation. The user must acknowledge historical scope before attachment; source/endpoint verification flags remain false. Only the named coding dimension/scale changes. Newer similarly named variants and free aliases do not inherit results. Original run date stays separate from retrieval date in portable decision artifacts. Benchmark workflow seconds are not API latency or decode speed.

### Reviewed public evidence pack

V13 includes named historical HumanEval, MATH, strict-prompt IFEval and MMLU-Pro values for four checkpoint families in the [Qwen Team report dated 19 September 2024](https://qwenlm.github.io/blog/qwen2.5-llm/). Exact model-ID aliases are explicitly listed; there is no fuzzy matching by similar names. Publication and source-check dates are separate from an unknown measurement timestamp. Sample size and intervals stay absent. Results describe that publisher comparison; they do not establish hosted quantization/settings equivalence or current catalog availability. Applying a metric is an explicit user action and chooses its exact comparison scale.

Provider endpoint metadata is observed separately using the [OpenRouter endpoints API](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model). A route keeps its own prices, provider/tag, quantization, reported region and native percentiles; the app never combines one route's lowest price with another route's fastest timing. Provider-defined whole-response throughput includes TTFT, as explained in the [official performance guide](https://github.com/OpenRouterTeam/docs/blob/main/guides/best-practices/latency-and-performance.mdx). It is not invertible into a workload response time or usable as pure decode speed. Unreported P95, confidence bounds, sample size and region remain unknown.

## 2. Hard limits precede preferences

All required evidence must be available. Budget, quality, response-time, context and open-weights checks must pass, along with explicit availability restrictions. Missing evidence is distinct from a known failed limit. A candidate outside the limits has no weighted rank. Moving a preference slider never rescues it.

The gap view separates missing evidence, non-relaxable availability failures and numerical adjustments. It orders suggestions by evidence gaps and number of changed constraints; it does not add dollars, quality points and seconds into a fictitious common distance. The user must choose a suggested change.

### V14 evidence policy and conservative bounds

The visible **Decision standard** chooses exploration or strict qualification. Exploration annotates supplied estimates; it does not turn metadata into verified measurements. Strict mode independently checks each required quality dimension, price observation and latency measurement for source, method, original observation date, minimum sample count, endpoint identity, declared interval confidence and applicable load scope. Missing, fictional or stale evidence adds a non-relaxable Evidence failure before ranking. A larger budget or different weight cannot remove it.

The policy includes an explicit ISO UTC `asOf`. The interface shows that review time and offers an explicit refresh action. Saved and locked artifacts reproduce the same time-relative checks without consulting a new reader's clock. A saved checklist therefore describes its recorded review time, not a freshness guarantee forever.

Conservative mode filters, ranks and plots the quality lower confidence bound and the supported response upper confidence bound. Labels distinguish these from the retained point estimates. Missing or mismatched intervals leave the relevant value unknown. These per-metric intervals do not establish simultaneous coverage across multiple models/dimensions or a joint serial-fallback latency guarantee. The measured-profile dialog computes a seeded bootstrap and attaches it only after an explicit action, without changing the sample values, source or measurement date.

Default frontend checks use 30 quality cases and 100 successful response samples. These are configurable review requirements, not a statistical proof of sufficient representativeness. Source text, reviewer labels or `source_verified` fields supplied by a user cannot grant authenticated approval. A service's independently enforced server governance is a separate policy, whose requirements and version are visible.

## 3. Exact ranking formula

For each eligible candidate:

```text
score / 100 =
    quality_weight × quality_score / 100
  + cost_weight    × (1 − monthly_cost / monthly_budget)
  + latency_weight × (1 − response_seconds / response_limit)
```

Weights are nonnegative and normalize to one. Normalization uses the declared 0–100 quality scale and the user's hard limits. It **does not use the minimum or maximum across the candidate pool**. Adding another candidate alone does not change an existing candidate's numerical score, although its rank may change. Changing budget or response limits changes the headroom terms as well as eligibility.

The interface exposes raw values, normalized values, weights and each point contribution. Weight sensitivity varies one preference while preserving the ratio of the other two. Ablation sets one soft objective to zero and renormalizes the others while retaining every hard constraint. These are decision diagnostics, not a proof that the ranking reflects a user's true utility. Exact ties preserve the input order, which is retained in exported snapshots.

## 4. Cost model

The engine computes in USD. The baseline is input and output token volume multiplied by the supplied per-million prices. Optional assumptions split realtime input into normal, cached-read and cache-write volume; apply separately supplied batch rates; add per-request prompt/tool tokens and fees; and multiply billed volume/attempt fees by the declared additional retry rate. Cache percentages refer to realtime **token volume**, not the percentage of requests with a cache hit.

Volume scaling affects usage and request counts. A negotiated discount applies to modeled usage, not fixed ownership charges. Monthly evaluation, infrastructure, compliance and operations costs are then added, plus one-time fine-tuning cost divided by the chosen amortization months. These amounts are user assumptions, not a provider quote.

Missing applicable cache/batch rates leave cost unknown. Unknown extra request fees remain explicitly unmodeled unless supplied. Conditional raw pricing tiers cannot be reduced to a reliable monthly scalar without a workload distribution; those listings require an explicit reviewed pricing profile/override. Regional quotes and non-USD rates can be supplied as pricing profiles; conversion requires a manual USD rate with FX source and date. The application does not fetch exchange rates, choose a compliant region or apply an undisclosed discount.

Volume curves and ±20% scenarios hold quality and speed fixed. They are cost sensitivities, not evidence that quality or latency stays constant under increased load. Taxes and unspecified fees remain excluded. Open weights do not imply zero hosting cost.

## 5. Latency: estimates, measured distributions and queue scenarios

### Parametric estimate

```text
response_seconds = TTFT_ms / 1000
                 + average_response_tokens / decode_tokens_per_second
                 + additional_network_ms / 1000
                 + additional_queue_ms / 1000
```

Only add network/queue delay that was not already included in TTFT. Monthly output volume does not determine the duration of an individual answer. In the support example, average response length changes from 200 to 100 tokens; that explains the observed reduction in response estimates.

Output tokens divided by the complete request duration is wall-time throughput, not pure decode speed. Provider output counts can include hidden reasoning. The importer never silently uses this ratio as decode speed.

### Explicitly accepted observed workload

A completed benchmark records end-to-end timings, sample counts, token distributions, source/run ID, observation time and concurrency conditions. A user can explicitly accept its mean for a declared workload scope. The calculator uses it only while average output tokens, prompt percentiles, peak QPS and concurrent-user assumptions exactly match that scope. Additional network/queue inputs must be zero because observed total time already includes them. Any scope change makes latency unknown; it is not extrapolated.

Null prompt percentiles and zero QPS/concurrency record unknown or unmodeled load; they are not evidence of measured capacity. A sample mean or a P95 from a handful of cases is not a production tail-latency guarantee. Prompt length, caching, provider load, routing and concurrency require representative load testing. The rough relation QPS × mean duration gives an implied number of requests in flight, not a provider capacity limit.

### Empirical P50/P95 at an accepted load stratum

An empirical profile contains actual response samples, successful/failed/unattempted categories, token counts, requested/effective IDs, source/date and conditions. Profiles are grouped by exact average response length, prompt P50/P95, target QPS and concurrency cap. A user may choose a profile ID when several match. Observed mean, P50 and P95 use successful timed responses only; failures and attempted counts remain visible.

Quantiles use the nearest observed rank `ceil(p × n)`. A bounded probe with fewer than 100 successes has fewer than five observations supporting its upper 5% tail. Its P95 is descriptive, not a population guarantee. A seeded percentile bootstrap can resample the stored successes for an uncertainty diagnostic; seed, repetitions, statistic, confidence and sample size are returned. IID/representativeness assumptions can fail with correlated load and drift. Failed responses do not become zero-duration successes.

Provider aggregate P90/P99 are not interpolated into P95. A parametric mean cannot satisfy a measured-P95 requirement. Changing the accepted workload/load stratum makes the empirical estimate unknown rather than extrapolating.

### Explicit M/M/c mean queue scenario

A separate assumption-based queue model is available only for service-only samples explicitly marked as excluding both network and queue. The user must accept Poisson arrivals, exponential service duration and identical service slots. Let mean service time be `S`, arrival rate `lambda`, slots `c`, offered load `a = lambda × S`, and utilization `rho = a/c`. If `rho >= 1`, the scenario is unstable and no latency estimate is returned.

The implementation uses the Erlang-C wait probability and `mean_wait = P(wait) × S / (c − a)`. Total modeled mean is service time + mean wait + explicitly additional network delay. Entered peak QPS and concurrent slots must agree with the scenario. Real burstiness, time-varying routing and heavy-tailed service may invalidate these assumptions. This model does not infer P50/P95, provider quotas or sustained capacity. Tests check known M/M/1 and M/M/2 arithmetic and rejection of end-to-end samples as service-only evidence.

## 6. Pareto analysis and uncertainty

An eligible model dominates another when it is no worse on quality, cost and response latency, and is strictly better on at least one. Identical triples do not dominate each other. The frontier is computed with an O(n log n) sweep and is checked against exhaustive comparisons in tests.

The chart can display supplied quality intervals and report hard-limit crossings. Conservative interval dominance requires all three intervals: a candidate's worst end must be no worse than another's best end. This is a sensitivity statement, not a statistical significance test or a jointly calibrated confidence region. No uncertainty band is invented from point estimates.

The compromise/knee option minimizes distance to an ideal point after range-normalizing the current frontier. It is explicitly a heuristic, depends on the candidate pool and gives equal importance to three objectives. It does not replace the user's weighted ranking.

At large sizes, the SVG overview draws up to 800 representative points and discloses that cap. The complete candidate table, export and area-brush queries retain the full valid set. Keyboard selection, orbit controls and the table provide alternatives to pointer interaction.

## 7. Evaluation and statistical interpretation

Datasets have immutable version IDs, content hashes and lineage. Runs preserve their dataset version and actual model/judge identities. Exact matching normalizes whitespace but remains case-sensitive and rejects truncated results. Human cases wait for review. Judge ensembles use explicitly chosen fixed endpoints and retain per-judge results; an incomplete required ensemble does not become a successful grade.

The statistics report completion separately from scores. Missing or failed results are not silently scored zero. Paired comparisons use only cases available for both candidates. Report the paired sample size; a high score on a tiny surviving subset is not evidence of robust performance.

- Exact-match proportions use 95% Wilson intervals under a binomial interpretation.
- Mean scores and paired differences use a seeded percentile bootstrap over cases. Repeats, seeds, sample sizes and the resampling unit are recorded. Cases must be representative and sufficiently independent for population interpretation. Tiny uniform samples can produce misleadingly narrow bootstrap intervals.
- Pairwise win rates give ties half a win. They are not accuracy.
- Exact paired outcomes use a two-sided discordant-pair binomial/McNemar test with Holm correction across pairwise tests. Subjective judge means are not presented as a significance finding.
- Human reviews preserve revisions. Agreement is computed on common binary labels from distinct reviewers. Cohen's kappa is undefined when expected agreement is one. Local reviewer labels are self-reported; authenticated server reviews attribute actual accounts.
- Judge-minus-human differences and absolute deviations provide calibration diagnostics. Neither human agreement nor a judge ensemble establishes ground truth.

See the primary descriptions of [paired bootstrap](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html) and [McNemar testing](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html). These are methodological references; this lightweight implementation does not require SciPy or statsmodels at runtime.

## 8. Decisions, collaboration and monitoring

A decision artifact includes every candidate, source metadata, constraints, workload, weights, component scores, outcomes, artifact version and engine version. SHA-256 detects content changes. It is not a digital signature or proof of an honest author. Verification recomputes the full result with the indicated engine. V12 artifacts are checked by the bundled frozen V12 engine and serializer. V13 records additional quality checks and empirical/queue summaries. V14 freezes the evidence policy, readiness reasons and point/bound distinction. Frozen V12 and V13 implementations remain bundled for verification of their original records. Other unsupported versions require their matching release; they are not silently reinterpreted.

Locked links include full evidence, subject to URL-size limits; larger decisions use JSON files. They do not upload to a public service. Anyone receiving a link can read it, including freeform evidence notes. Review those notes before sharing. API keys and prompt/response fields are excluded by allowlists; a secret manually pasted into prose cannot be recognized reliably.

Team owners manage roles, editors submit decisions, and reviewers/owners approve another author's version. Revisions do not overwrite prior decisions. A server administrator can still alter its SQLite database; the audit trail is not independently notarized or compliance-certified.

Monitoring compares observed values only within model, quality scale and measurement-source groups. It needs enough observations for separate baseline/recent windows. A quality drop or cost/latency rise produces a descriptive alert, not a causal attribution. Durable schedules, leases, next-run times and run records live in SQLite. Scheduled metadata/benchmark work requires both an enabled schedule and operator `SCHEDULER_ENABLED=1`; missed intervals coalesce. Rules have thresholds and minimum samples; alerts have audited acknowledgements. A sleeping host does not execute checks. No paid inference or external email/chat is started automatically.

A service policy binds an exact team decision, completed run, model catalog pins and frozen human grade revisions. Publishing requires a current independent approval for both decision and policy, authorized ownership, intact evidence, eligible reviewers and fresh model pins. Role revocation, stale/mismatched cards or changed grade revisions invalidate gates. Catalog hashes pin observed metadata, not immutable vendor weights. The approved endpoint returns a pull configuration with validity gates; consumers must enforce them before using the policy.

### V14 service governance, audit checkpoints and spend episodes

A newly created service has immutable, versioned governance: two independent decision approvals, two independent policy approvals, distinct-case and measurement-age requirements, a minimum quality lower bound and maximum interval width. Imported records are disabled by default. Owners can explicitly revise these requirements with a reason; earlier policy approval is not silently reused for a new governance version. Legacy services retain explicitly labeled compatibility rules until deliberately revised.

The server recomputes exact grades from stored answers/reference strings and intervals from archived cases/current human revisions. Repeated prompt/reference tasks cannot inflate the distinct-case requirement. Supplied aggregate means and copied readiness badges do not satisfy the gate. The latest vote from each currently eligible independent reviewer counts once; an active objection blocks publication, and membership revocation removes the old review's authority. An optional P95 gate requires actual successful response samples. It characterizes the stored workload, not an SLA across arbitrary production traffic.

For imported or human-derived evidence, `measurement_observed_at` records the original observation time; an import, archive or review timestamp is not substituted. Guest users can stage and grade supplied answers for a one-to-six-model shortlist locally. An authenticated benchmark stages the same version/hash of a golden set and exact model IDs, presents its call plan, and starts only on an explicit run action. The quality-apply flow retains sample size, confidence method, dataset lineage and original measurement date.

Decisions, review revisions, policies, governance and audit rows have append-only API/database protections. Scope-specific audit verification and checkpoint exports detect ordinary mutation/link damage. An administrator able to rebuild storage can defeat a locally rebuilt chain; independent retained checkpoints and backups remain necessary for stronger custody requirements.

Cumulative-spend rules sum submitted individual cost events over a UTC calendar month or rolling 24 hours. They do not use the old per-call mean or silently replace missing costs with zero. Source/model filters, idempotent observation keys, active alert episodes, acknowledgements and observed recovery are separate records. Repeated breaches do not flood the inbox; missing data does not resolve an active incident. The ledger excludes unreported provider charges and must not ingest both aggregate totals and the same underlying events.

The Workspace readiness view reports actual identity, audit, catalog, quota, monitoring and publication state. Accessible SQLite storage is not labeled durable until the operator verifies restart/restore. Private/team history requires authenticated identities so approvals remain attributable; guest calculations, local snapshots and supplied-answer analysis remain available.

### V15 fixed monitoring baselines and receipts

A reference window freezes the actual sample values, IDs, dates, exact source/model/scale, arithmetic mean and content hash from an authorized observation series. Subsequent rules compare equivalent submitted series; they do not calibrate changing workloads automatically. Stale or absent data cannot imply recovery. Persisted catalog watch state and bounded scheduler backoff survive process restart; five consecutive failures pause the schedule until reviewed.

Scoped telemetry batches validate first and commit observations, idempotency entries, audit and receipt atomically. A repeated external ID with changed content conflicts instead of silently overwriting or accepting it. OTLP/HTTP JSON ingestion retains only allowed identity and numeric measurements; prompt/response attributes, events and links are discarded. Failed spans never become successful response samples, and unreported charges remain unknown. Receipts confirm storage, not authenticity of supplied telemetry.

## 9. Integration and operating limits

JSON/CSV/Markdown artifacts, Promptfoo configuration and JSONL exports support other engineering workflows. Promptfoo makes its own calls using the operator's environment key; review its configuration, exact matching conventions and grading providers first. Human cases are excluded from automatic assertions and remain explicit manual-review records. See [Promptfoo configuration](https://www.promptfoo.dev/docs/configuration/reference/) and [its OpenRouter provider](https://www.promptfoo.dev/docs/providers/openrouter/).

A bounded optimizer enumerates every unordered candidate pair and both workload-class allocation grids among at most 40 explicitly selected models. It minimizes expected monthly USD subject to per-class quality/scale, global additional quality minima/context/openness, cost and latency constraints. It reports search counts, grid spacing, alternatives, gaps and a single-model baseline. It is optimal only over that declared search space, not every possible router. Each class has explicit minimum quality; the planner never averages incomparable quality into a routing score.

Routing simulation includes a primary share, a serial fallback rate and costs of fully billed failed attempts, with fixed ownership costs counted once. Routed quality remains unknown until measured. Exported planning JSON is disabled by default. Approved service policies can be pulled through scoped bearer tokens. The included adapter writes only valid, unexpired policy documents and supports Prometheus scraping and batched observation ingestion. Published policy sets expire after 60 seconds. The opt-in `policy_runtime.py` consumer validates expiry, integrity, gates and model pins, selects an approved route from a deterministic request-ID hash, and allows one pinned fallback only for an explicitly retryable transport failure. It checks expiry again before fallback. The application supplies its own provider transport and logs every attempted cost; importing the module or publishing a policy does not switch external traffic. Tokens expire, can be revoked, store hashes only, and recheck team membership. The consuming router/feature-flag integration remains explicit. The existing live route is an explicit bounded free-model call, not deployment of a traffic router.

Core and heavy-pipeline engine timing results are measurements on one runtime, excluding DOM, networking and inference. Large-set analysis and the optimizer use a worker with latest-job-wins cancellation; stale results cannot replace newer inputs. Full worst-case diagnostics exceed 100 ms. Native browser input/animation timing is a separately runnable measurement, not established by Node CPU timings. They are not universal sub-100-ms guarantees. Large evidence files and hosted calls have intentional bounds. Production operations require durable storage, backups, valid TLS/proxy configuration, provider availability checks and review of the current hosting/privacy requirements.

## Primary data and tool references

- [OpenRouter model schema, price units and conditional pricing](https://openrouter.ai/docs/guides/overview/models)
- [OpenRouter models endpoint](https://openrouter.ai/api/v1/models)
- [SciPy bootstrap methodology and pairing](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html)
- [statsmodels McNemar test](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html)
- [Promptfoo configuration reference](https://www.promptfoo.dev/docs/configuration/reference/)
- [Promptfoo OpenRouter integration](https://www.promptfoo.dev/docs/providers/openrouter/)

## V15.1 decision science (engine 15.0.0 for new scientific records)

See [SCIENCE-UPDATE.md](SCIENCE-UPDATE.md) and `methodology.html#decision-science` for the reproducible formulas, source attribution, posterior assumptions and weight-scenario methodology. Existing engine 14.0.0 linear decision snapshots retain their prior numerical behavior. The new comparison gate checks declared scale, dimension, dataset revision and grading identity; it cannot establish independent evidence truth. The historical LiveBench category scores are equal-subtask means, not a case-level Bernoulli accuracy or official aggregate. Rebuild with `python scripts/build_livebench.py`. No training/benchmark contamination-free claim is made.

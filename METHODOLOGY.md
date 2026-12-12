# Constraint First: decision methodology

**Engine 12.0.0 · Artifact schema 1 · Research-methods note, not a peer-reviewed paper**

Constraint First estimates which supplied model candidates satisfy a workload's hard limits, then ranks the eligible candidates by stated preferences. It cannot establish production accuracy, availability or an SLA from a catalog listing.

## 1. Data and provenance

The default workspace is empty. The public catalog comes from the [OpenRouter models API](https://openrouter.ai/api/v1/models), with the exact upstream IDs and names. A listing is evidence that the registry reported those fields at the observation time; it is not independent verification of a model's identity, license, quality or availability. The application never replaces missing real quality or speed with fictional values.

Each fetched listing records the source URL, observation timestamp, provider-record hash, catalog snapshot identity and observed card version. `observed_at` is when this application retrieved the record, not necessarily when the provider last changed its price. Successful refreshes record changed versions. Absence from a later snapshot is not proof of retirement. Explicit provider retirement/expiry status excludes a candidate; an announced future expiry is a warning. A frozen decision uses its stored lifecycle status rather than the reader's clock.

The four opt-in practice candidates—Atlas, Nova, Arc and Sage—are invented arithmetic fixtures. Their quality scores, speed and prices have no public benchmark, sample size, measurement date or confidence interval. Assigning them statistical provenance would be misleading.

### Quality

Every supplied score has a type, scale/dataset version, source, method, date and optional sample count/interval. Evidence types distinguish estimates, public benchmark claims, exact-match tests, judge assessments and human grading. Imported or manually entered claims are not independently verified by the application.

Choose one dimension: overall, reasoning, coding, instruction-following or safety. Scores on different dimensions or benchmark scales are not averaged or silently compared. Multiple real candidates with missing or incompatible scale identifiers cannot rank together until a common scale is selected. A 92/100 judge rubric score is not 92% task accuracy; an arena Elo is not directly a 0–100 score. Import the metric with its actual method rather than inventing a conversion.

## 2. Hard limits precede preferences

All required evidence must be available. Budget, quality, response-time, context and open-weights checks must pass, along with explicit availability restrictions. Missing evidence is distinct from a known failed limit. A candidate outside the limits has no weighted rank. Moving a preference slider never rescues it.

The gap view separates missing evidence, non-relaxable availability failures and numerical adjustments. It orders suggestions by evidence gaps and number of changed constraints; it does not add dollars, quality points and seconds into a fictitious common distance. The user must choose a suggested change.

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

## 5. Latency: two distinct modes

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

A decision artifact includes every candidate, source metadata, constraints, workload, weights, component scores, outcomes, artifact version and engine version. SHA-256 detects content changes. It is not a digital signature or proof of an honest author. Verification recomputes the full result with the indicated engine. An engine-version mismatch requires the matching release; it is not silently reinterpreted.

Locked links include full evidence, subject to URL-size limits; larger decisions use JSON files. They do not upload to a public service. Anyone receiving a link can read it, including freeform evidence notes. Review those notes before sharing. API keys and prompt/response fields are excluded by allowlists; a secret manually pasted into prose cannot be recognized reliably.

Team owners manage roles, editors submit decisions, and reviewers/owners approve another author's version. Revisions do not overwrite prior decisions. A server administrator can still alter its SQLite database; the audit trail is not independently notarized or compliance-certified.

Monitoring compares observed values only within model, quality scale and measurement-source groups. It needs enough observations for separate baseline/recent windows. A quality drop or cost/latency rise produces a descriptive alert, not a causal attribution. The operator can explicitly schedule bounded benchmark commands; the app does not install a schedule or run paid background calls automatically.

## 9. Integration and operating limits

JSON/CSV/Markdown artifacts, Promptfoo configuration and JSONL exports support other engineering workflows. Promptfoo makes its own calls using the operator's environment key; review its configuration, exact matching conventions and grading providers first. Human cases are excluded from automatic assertions and remain explicit manual-review records. See [Promptfoo configuration](https://www.promptfoo.dev/docs/configuration/reference/) and [its OpenRouter provider](https://www.promptfoo.dev/docs/providers/openrouter/).

Routing simulation includes a primary share, a serial fallback rate and costs of fully billed failed attempts, with fixed ownership costs counted once. Routed quality remains unknown until measured. Exported policy JSON is disabled by default and requires an adapter to a specific router/feature-flag platform. The existing live route is an explicit bounded free-model call, not deployment of a traffic router.

Engine timing results are measurements on one runtime, excluding DOM, networking and inference. They are not universal sub-100-ms guarantees. Large evidence files and hosted calls have intentional bounds. Production operations require durable storage, backups, valid TLS/proxy configuration, provider availability checks and review of the current hosting/privacy requirements.

## Primary data and tool references

- [OpenRouter model schema, price units and conditional pricing](https://openrouter.ai/docs/guides/overview/models)
- [OpenRouter models endpoint](https://openrouter.ai/api/v1/models)
- [SciPy bootstrap methodology and pairing](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html)
- [statsmodels McNemar test](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html)
- [Promptfoo configuration reference](https://www.promptfoo.dev/docs/configuration/reference/)
- [Promptfoo OpenRouter integration](https://www.promptfoo.dev/docs/providers/openrouter/)

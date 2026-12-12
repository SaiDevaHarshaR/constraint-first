# V13 engine contracts

All calculations are local and deterministic for a supplied snapshot. Worker timing metadata is diagnostic, not part of the mathematical result. No module makes inference calls.

## Simultaneous quality requirements

```js
constraints.qualityDimension = 'coding'; // ranking dimension
constraints.qualityScale = 'my-coding-set:v3';
constraints.qualityMinimums = {
  reasoning: {min: 80, scale: 'my-reasoning-set:v2'},
  coding: {min: 85, scale: 'my-coding-set:v3'},
  safety: {min: 95, scale: 'my-safety-set:v1'}
};
```

Each enabled minimum must pass on its exact scale. Dimensions are never averaged. Missing evidence or a mismatched scale prevents eligibility; soft weights cannot fix that. `qualityChecks` records each dimension's score, minimum, expected and observed scale, status and numeric gap when comparable. A failure uses `failedConstraints: ['quality:coding']`; missing evidence uses `unknownFields: ['quality_dimensions.coding']`.

Without these optional requirements, V12 default calculation values and row structure remain intact. Decision-envelope verification must still dispatch by engine version, rather than silently rewriting an old artifact's methodology.

## Empirical latency

`engine/latency.js` exports `summarizeLatencyProfile`, `empiricalLatencyStatus`, `bootstrapLatencyInterval`, `queueLatencyScenario`, and validators.

```js
model.latency_mode = 'empirical_distribution';
model.latency_profiles = [{
  id: 'probe-v1', source: 'load-probe/run-123', date: '2026-12-12',
  measurement_kind: 'end_to_end',
  workload_scope: {
    avgResponseTokens: 200, promptP50Tokens: 300, promptP95Tokens: 600,
    peakQps: 2, concurrentUsers: 4
  },
  conditions: {
    target_qps: 2, actual_qps: 1.9, concurrency_cap: 4,
    observed_max_concurrency: 3, network_included: true,
    note: 'Bounded probe; no sustained-capacity claim'
  },
  response_samples: [
    {success: true, latency_seconds: 2.1, input_tokens: 300, output_tokens: 200},
    {success: false, latency_seconds: 60, input_tokens: null, output_tokens: null}
  ]
}];
workload.latencyStatistic = 'p95'; // mean (default), p50, p95
workload.latencyProfileId = 'probe-v1'; // required if multiple profiles match
```

This is a schema example, not real evidence. Limits are 30 profiles per model and 2,000 response samples per profile. Source and date are required. All five scope fields must be explicit and match exactly; there is no nearest-stratum, token-length or load interpolation. Supplied target QPS/cap conditions must agree with accepted scope. A configured target/cap does not establish sustained capacity.

Mean/P50/P95 describe successful responses. Quantiles use the value at `ceil(p × n)` without interpolation. Failed attempts are counted separately and never become zero-duration successes. Sparse upper tails are labeled. Neither a parametric mean nor the older `observed_workload` mean-only mode can satisfy a P50/P95 requirement.

`bootstrapLatencyInterval(profile, options)` is optional seeded percentile resampling of the chosen sample statistic. It is not run automatically and requires actual samples. It assumes IID observations within one stratum; correlation, selection bias, sparse tails and failed responses limit interpretation. This is not a future-request prediction interval or SLA.

## Explicit queue scenario

```js
workload.queueScenario = {
  enabled: true, accepted: true, profileId: 'service-only-v1',
  arrivalQps: 0.2, servers: 1, additionalNetworkMs: 100
};
```

Only `measurement_kind: 'service_only'` profiles with `conditions.queue_excluded: true` and `conditions.network_included: false` can provide the service mean. End-to-end response times and output/total-wall-time throughput are ineligible. Response length and prompt percentiles must still match exactly. Workload peak QPS/concurrency must match explicitly chosen scenario arrival rate/service slots. Ordinary workload network/queue offsets must be zero to avoid double counting.

This is an accepted M/M/c planning assumption: Poisson arrivals, independent exponential service, identical service slots, infinite waiting room, no batching or provider throttling. With service mean `s`, arrival rate `λ`, and slots `c`, utilization is `ρ = λs/c`. Erlang-C mean wait is added to `s` and network overhead. Utilization at or above one returns unknown: this assumed queue has no finite stationary mean. Only modeled mean is supplied; P50/P95 stay unknown. Slots are a declared capacity assumption, not inferred from concurrent users or API quota.

References checked: [Georgia Tech M/M/c equations, slide 21](https://www2.isye.gatech.edu/~sman/courses/6644/Module05Q-QueueingSlides_171025.pdf), [SciPy percentile-bootstrap definition](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html). No SciPy dependency is introduced.

## Two-model allocation optimizer

```js
import {optimizePortfolio} from './engine/portfolio.js';
const plan = optimizePortfolio(models, constraints, workload, {
  candidateIds: ['provider/cheap', 'provider/strong'],
  classes: [
    {id: 'routine', share: 0.7, minQuality: 70,
     qualityDimension: 'overall', qualityScale: 'my-set:v1'},
    {id: 'complex', share: 0.3, minQuality: 90,
     qualityDimension: 'overall', qualityScale: 'my-set:v1'}
  ],
  fallbackRate: 0.1, gridStep: 0.1
});
```

Every distinct endpoint pair and per-class grid allocation is searched. Select 2–40 explicit candidates; both classes have positive shares totaling one. Grid steps must divide one and fall between 0.05 and 1. No catalog is silently truncated: the optimum is only for this shortlist, grid and assumptions. Objective: minimum expected monthly USD, then expected mean response time, then stable IDs/allocations.

Class-specific quality bars replace the single-model ranking bar only for that class. Additional dimension minima, context, open weights, availability, response limits and total budget remain hard checks. Class shares describe the same fractions of requests/input/output tokens; class-specific token mixes require separate scenarios. Router classification accuracy is not inferred.

A→B fallback is fully billed and serial. B must independently meet that class's quality bar. Any positive fallback probability requires its serial mean path to fit the response limit. P50/P95 cannot be added to create routed percentiles, so percentile-based fallback is rejected. Fixed TCO is counted once. Routed `quality` is `null`.

The return includes `recommendation`, feasible `alternatives`, `singleModelBaseline`, per-class `gaps`, `assumptions`, and exact `search` scope. `success: true, feasible: false` differs from invalid input. A cheaper single-model baseline stays visible rather than implying that two models are always better.

## Worker integration

```js
import {EngineClient} from './engine/client.js';
const client = new EngineClient();
try {
  const result = await client.analyze({
    models, constraints, workload, weights,
    diagnostics: true, portfolio: portfolioOptions // optional
  });
  // result.analysis, diagnostics, portfolio, timing, jobId
} catch (error) {
  if (error.name !== 'AbortError') showError(error.message);
}
// On teardown:
client.dispose();
```

New requests reject old promises with `AbortError`; running superseded workers are terminated to stop obsolete CPU work. A 24ms debounce coalesces edits. Inputs are detached first. Timing separates core engine, diagnostics, optimizer, optional resampling, input-copy and round trip. Unavailable-Worker fallback explicitly reports `execution: 'main-thread-fallback'`; it is not nonblocking.

Diagnostics include three sensitivity series, objective ablations, supplied-interval comparisons, a labeled knee heuristic and gaps. Sensitivity/ablation rank lists contain the top 20 plus `totalRanked`/`truncated`; use `fullDiagnostics: true` for full lists. The core result retains all candidates and the exact full frontier. Optional `latencyInterval: {modelId, profileId, statistic, repetitions, seed, confidence}` requests worker resampling.

See `PERFORMANCE.md` and machine-readable reports. Node computation time is not browser input-to-paint latency. The actual-browser fixture measures messaging, animation frames and input callbacks when Chromium is available; it cannot substantiate responsiveness without a successful run.

## V14 evidence assurance (deterministic)

`engine/evidence.js` and the frontend re-export `assets/evidence-policy.js` expose:

- `DEFAULT_EVIDENCE_POLICY`
- `normalizeEvidencePolicy(policy)`
- `validateEvidencePolicy(policy)`
- `evaluateEvidenceReadiness(model, constraints, workload, policy, asOf?)`

Attach `constraints.evidencePolicy` to opt into the checklist. Omission preserves older exploration behavior; V14's UI supplies an explicit policy. A concrete policy is:

```json
{
  "mode": "strict",
  "asOf": "2026-12-12T12:00:00Z",
  "quality": {
    "minSamples": 30,
    "maxAgeDays": 180,
    "requireInterval": true,
    "minConfidence": 0.95,
    "requireEndpoint": true,
    "requireReview": false
  },
  "latency": {
    "minSamples": 100,
    "maxAgeDays": 30,
    "requireInterval": false,
    "minConfidence": 0.95,
    "requireEndpoint": true,
    "requireLoad": true,
    "requireReview": false
  },
  "pricing": {"maxAgeDays": 7, "requireSource": true},
  "useConservativeBounds": false
}
```

`asOf` is mandatory and frozen. No qualification path reads the current wall clock. Ordinary edits retain the review time; refreshing that time is an explicit user action. Missing observation dates, impossible calendar dates, future observations and over-age measurements have separate actionable reasons. Publication/import/check dates never substitute for measurement dates.

The sample/age thresholds are configurable policy choices. They do not establish dataset representativeness or enough statistical power, and do not constitute a service-level agreement. Per-metric intervals do not provide simultaneous coverage across all dimensions, endpoints or serial fallback paths; adding upper bounds is a planning check, not a calibrated joint confidence interval.

### Result and effect on ranking

Each evaluated row includes `evidenceReadiness` with `ready`, `level`, `mode`, `asOf`, `origin`, `reasons`, `metrics`, `conservative`, the expanded `policy` and interpretation limits. Each reason includes a stable `code`, `metric`, optional quality `dimension`, `detail`, and `action`.

- `explore` retains numerical qualification and attaches the gaps.
- `strict` excludes unmet evidence requirements before scoring and Pareto analysis. It adds `Evidence` to `failedConstraints` and `nonRelaxableConstraints`, and `evidence_policy` to `unknownFields`. Changing budget or soft weights cannot remove that block.
- `useConservativeBounds: true` uses the compatible lower quality interval bound and the matching upper latency interval bound for hard constraints and scores. Extra hard quality dimensions use their own lower bounds. Missing bounds make those metrics unknown; no point-estimate fallback occurs. Original points remain in `pointEstimates`, and `estimateBasis` is `confidence_bounds`.

Every selected quality axis and additional hard quality dimension needs its own matching named scale, source, method, original measurement date, actual sample count and exact requested model ID (`model_id`, `endpoint`, or `requested_model`). A checkpoint name alone is not a route-specific evaluation. Interval completeness requires numeric ordered bounds containing the estimate, a named method, actual sample count and an explicit probability in `confidence_level` (or numeric `confidence`). Legacy descriptive confidence text is retained but cannot satisfy an interval requirement.

A numeric score, `kind: reviewed`, `source_verified: true`, or a typed reviewer name cannot authenticate itself. Levels describe supplied metadata (`illustrative`, `sourced`, `measured`, `unknown`), and `review.verified` remains false offline. `requireReview: true` deliberately remains blocked in this engine: independent organizational review is verified against authenticated server records by service governance. It is not inferred from local JSON.

### Latency intervals and identity

Measured profiles retain `method`, `model_id`, source/date, exact workload scope, load conditions and actual samples. Strict load evidence asks for nonzero target and actual QPS, concurrency cap and observed maximum, prompt percentiles and recorded network inclusion. A target/cap is not achieved capacity. Samples requested from different endpoint IDs are rejected as mixed evidence. Reported effective model IDs remain visible separately; the requested ID does not prove immutable vendor weights.

Optional intervals are keyed by the statistic they describe:

```json
{
  "intervals": {
    "p95": {
      "low": 1.2,
      "high": 1.6,
      "confidence": 0.95,
      "method": "Percentile bootstrap within one accepted empirical load stratum",
      "n": 100,
      "seed": 1729,
      "repetitions": 500
    }
  }
}
```

These numbers illustrate the schema only. Attach intervals calculated from actual stored samples, not this example. The validator checks exact successful sample count and that the recorded statistic lies inside its bounds. An empirical P95 is not itself a confidence bound; P90/P99 cannot supply a P95 interval. The deterministic bootstrap helper is available, but it does not silently attach results or establish IID/representativeness assumptions.

### Artifact compatibility

Current artifacts use engine `14.0.0` and retain the expanded evidence policy, original source metadata, response interval maps, readiness results and conservative-vs-point components. Verification recomputes them. V12 and V13 envelopes use bundled frozen implementations under `engine/v12` and `engine/v13`, with their original engine versions and hashes. A prior locked decision is not silently upgraded to the current scoring rules.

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

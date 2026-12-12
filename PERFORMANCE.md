# Performance verification — V12.0

**Measured on 12 December 2026.** This report records local calculation performance, not provider inference latency or a guarantee for every device.

## Environment and method

- Runtime: Node.js `v24.24.0` on `linux` / `x64`.
- CPU reported by the runtime: AMD EPYC 9V74 80-Core Processor.
- Shared execution environment; other processes and garbage collection can affect individual samples.
- 15 timed repetitions after one warm-up per dataset configuration.
- Deterministic synthetic datasets at 466, 1,000 and 5,000 candidates. Every candidate has complete synthetic evidence and passes the supplied hard limits.
- “Mixed” datasets contain dominated and non-dominated candidates. “All Pareto” datasets make every candidate non-dominated; this tests large frontier output, not necessarily the slowest possible input ordering.
- Median is the middle sorted observation. P95 uses the nearest-rank method. With only 15 observations, this P95 is the maximum observed time; it is not a reliable long-run latency-tail estimate.

Raw results: [tests/engine-performance.json](tests/engine-performance.json). Reproduction script: [tests/benchmark-engine.mjs](tests/benchmark-engine.mjs).

## Full calculation engine

Includes workload and constraint validation, cost arithmetic, latency calculation, explanation generation, hard filtering, weighted ranking, and Pareto computation.

| Candidates | Dataset | Frontier size | Median (ms) | Observed P95 (ms) |
|---:|---|---:|---:|---:|
| 466 | mixed | 21 | 4.502 | 10.781 |
| 466 | all Pareto | 466 | 1.889 | 3.700 |
| 1,000 | mixed | 34 | 5.966 | 21.629 |
| 1,000 | all Pareto | 1,000 | 2.460 | 16.106 |
| 5,000 | mixed | 56 | 19.999 | 71.272 |
| 5,000 | all Pareto | 5,000 | 13.070 | 17.906 |

## Pareto calculation alone

The exact three-objective implementation uses a sort and Fenwick prefix maxima: **O(n log n)** time and **O(n)** auxiliary space. Identical objective triples remain tied. Results preserve original candidate order.

| Candidates | Dataset | Median (ms) | Observed P95 (ms) |
|---:|---|---:|---:|
| 466 | mixed | 0.328 | 1.044 |
| 466 | all Pareto | 0.367 | 0.392 |
| 1,000 | mixed | 0.832 | 0.969 |
| 1,000 | all Pareto | 0.096 | 0.212 |
| 5,000 | mixed | 3.869 | 6.810 |
| 5,000 | all Pareto | 0.746 | 0.829 |

## Weight-only update

Reuses evaluated values and the frontier when the full model, workload and constraint signatures are unchanged. Timings include exact JSON signature generation, score recomputation, ranking, and result assembly. Any model, workload or hard-constraint change invalidates this cache.

| Candidates | Dataset | Median (ms) | Observed P95 (ms) |
|---:|---|---:|---:|
| 466 | mixed | 1.466 | 1.777 |
| 466 | all Pareto | 1.058 | 1.509 |
| 1,000 | mixed | 3.278 | 4.414 |
| 1,000 | all Pareto | 1.008 | 1.305 |
| 5,000 | mixed | 8.691 | 14.648 |
| 5,000 | all Pareto | 5.501 | 10.663 |

## What these timings exclude

- Browser DOM updates, style/layout/paint, animation frames, screen-reader processing and chart pointer interactions.
- Catalog download, network latency, account authentication and database operations.
- Model inference, AI judging, benchmark jobs and provider rate limits.
- Decision-artifact compression, hashing, large imports, statistical resampling and research diagnostics.
- Cold application startup and low-end/mobile hardware performance.

The measured engine samples were below 100 ms on this runtime. This is evidence of capacity for these fixtures, **not an end-to-end sub-100 ms guarantee**. The UI exposes calculation timing separately from rendering.

## Rendering bounds

- The candidate table is paginated; calculations still use the full candidate set.
- The SVG overview renders at most 800 candidate points, with a visible disclosure when sampling is active.
- The selected candidate and a deterministic representative sample of Pareto candidates are retained in the overview.
- Area selection queries every candidate with valid plotted axes, including candidates omitted from the rendered sample.
- The complete candidate table remains the precise and accessible data view.

The chart DOM regression checks the 5,000-candidate input and 800-point rendering limit. These are functional checks, not browser paint timings.

## Correctness gates

**63 JavaScript tests passed; 0 failed, skipped, or cancelled.** The final run covered calculation arithmetic, unknown evidence, hard constraints, incompatible scales, strict Pareto ties, optimized-vs-exhaustive dominance, supplied-interval dominance, weighted components, caching, TCO, observed-latency scope, lifecycle exclusions, statistical helpers, and complete decision-artifact reproduction.

For the optimized Pareto algorithm, randomized fixtures are checked against exhaustive pairwise dominance. The conservative interval sweep is separately checked against exhaustive interval comparisons.

A passing test suite verifies these specified behaviors. It does not certify real provider data, clinical/legal decisions, prediction accuracy, or production availability.

## Reproduce

From the project root:

```bash
npm test
node tests/benchmark-engine.mjs tests/engine-performance.json
node tests/chart-dom.mjs
```

Repeat measurements on the target deployment device and representative imported evidence before setting a product performance commitment. Keep engine timing separate from DOM/frame and API timing.

## Engine source identifiers

These SHA-256 values identify the engine files used for the recorded run. They are integrity identifiers, not signatures.

- `engine/index.js`: `0f278d3774551f2e03359c900403dd153b1409de48e6370797545aae4360f125`
- `engine/insights.js`: `c6f50439d9e03c68e0de6be540a74a5b672bcd1dffff9c73a473b1b6c072bbd2`

# V13 performance measurements

Measured 12 December 2026 in this execution environment. Fixtures are synthetic workload/evidence records, not AI benchmarks. No universal speed guarantee is implied.

## Core arithmetic and Pareto

| Candidates | Fixture | Full engine median | Full engine P95 | Pareto median | Weight-only median |
| ---: | --- | ---: | ---: | ---: | ---: |
| 466 | mixed | 3.027 ms | 5.995 ms | 0.423 ms | 0.878 ms |
| 466 | all Pareto | 2.551 ms | 4.617 ms | 0.104 ms | 0.916 ms |
| 1,000 | mixed | 4.578 ms | 11.024 ms | 0.558 ms | 1.731 ms |
| 1,000 | all Pareto | 3.935 ms | 30.855 ms | 0.138 ms | 1.939 ms |
| 5,000 | mixed | 22.323 ms | 67.257 ms | 4.575 ms | 15.174 ms |
| 5,000 | all Pareto | 16.456 ms | 24.041 ms | 0.630 ms | 6.259 ms |

Full engine includes validation, token/TCO costs, latency, explanations, hard filtering, ranking and exact Pareto. Weight-only timing includes an exact input signature before reusing eligibility/frontier.

## Heavy analysis pipeline

Full recomputation plus three dimension minima, 18 weight scenarios, three ablations, supplied-interval sweep, knee heuristic, gaps and exhaustive pair/allocation optimization on an explicit 40-model shortlist. Allocation step is 10%; serial fallback assumption is 10%. Fully eligible fixtures examine 188,760 allocations.

| Candidates | Fixture | Eligible | Pipeline median | Pipeline P95 |
| ---: | --- | ---: | ---: | ---: |
| 466 | all Pareto plus supplied intervals | 466 | 212.006 ms | 276.003 ms |
| 466 | heavy dimensional filtering | 47 | 10.886 ms | 12.501 ms |
| 1,000 | all Pareto plus supplied intervals | 1,000 | 209.867 ms | 253.650 ms |
| 1,000 | heavy dimensional filtering | 105 | 14.700 ms | 19.409 ms |
| 5,000 | all Pareto plus supplied intervals | 5,000 | 278.847 ms | 350.619 ms |
| 5,000 | heavy dimensional filtering | 571 | 94.089 ms | 157.558 ms |

The optimizer can dominate computation even for smaller catalogs. It runs in the provided worker; superseded jobs are terminated. Diagnostic rank outputs explicitly summarize the top 20 by default to reduce copying. Full candidate/engine/Pareto data are retained.

## Conditions and limits

- Runtime: v24.24.0, linux x64, AMD EPYC 9V74 80-Core Processor; container reports 9 logical CPUs.
- Fifteen repetitions after one warm-up. Nearest-rank P95 is the maximum of these fifteen runs; it is not a stable population-tail estimate or confidence bound.
- Fixtures and source-file SHA-256 values are recorded in tests/engine-performance.json. Each heavy repetition creates a fresh runner, avoiding unchanged-cache reuse.
- Excludes DOM/chart rendering, worker-message copies, network, inference, catalog loading, optional bootstrap resampling, artifact hashing and compression.
- Exact Pareto is O(n log n). Chart mark caps and table pagination are separate presentation policies.
- Evidence/constraint/workload changes recompute. Weight-only changes safely reuse filtering and frontier results.
- No universal sub-100ms completion promise. Worker computation protects the UI thread, but copying/rendering/browser/device costs still matter.

## Browser responsiveness status

tests/benchmark-browser-engine.py is an actual Chromium module-worker fixture: eight 5,000-candidate heavy jobs after warm-up, recording animation frames, queued input delay, snapshot-copy duration and round trip. All requests are served locally through Playwright routes; no inference or external services are used.

**Not verified in this environment.** Playwright’s Chromium binary is absent. /usr/bin/chromium is only a wrapper pointing to a missing executable. No replacement browser was downloaded. Node timings above must not be presented as input-to-paint measurements. The blocked status is recorded in tests/browser-engine-performance.json.

Run locally:

```sh
npm test
node tests/benchmark-engine.mjs tests/engine-performance.json
python tests/benchmark-browser-engine.py tests/browser-engine-performance.json
```

The browser fixture requires Playwright and Chromium; set CHROMIUM_PATH for a custom executable. It fails rather than fabricate browser results.

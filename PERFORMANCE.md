# V15 performance observations

**12 December 2026 · v24.24.0 · linux/x64 · AMD EPYC 9V74 80-Core Processor**

Results below are measured CPU times on this runtime. They are not a provider benchmark or a hardware-independent interaction SLA. The fixture uses synthetic metadata, never fictional data disguised as real model measurements.

## Core engine

15 repetitions after warm-up. Validation, cost/latency estimates, hard filtering, explanation strings, ranking and Pareto are included. The all-Pareto shape keeps every candidate on a meaningful tradeoff frontier.

| Candidates | Shape | Median ms | P95 ms |
|---:|---|---:|---:|
| 466 | mixed | 2.847 | 6.179 |
| 466 | all Pareto | 2.326 | 4.319 |
| 1,000 | mixed | 4.124 | 6.008 |
| 1,000 | all Pareto | 2.691 | 6.799 |
| 5,000 | mixed | 20.004 | 71.680 |
| 5,000 | all Pareto | 12.689 | 16.946 |

## Full diagnostics and bounded portfolio search

Includes three quality minima, 18 weight scenarios, ablations, interval/gap analysis, and exhaustive pair/allocation search on an explicit 40-model shortlist and 10% share grid. A fresh runner avoids reporting unchanged-cache hits.

| Candidates | Shape | Median ms | P95 ms |
|---:|---|---:|---:|
| 466 | all Pareto plus supplied intervals | 164.293 | 185.569 |
| 466 | heavy dimensional filtering | 10.600 | 14.207 |
| 1,000 | all Pareto plus supplied intervals | 174.535 | 234.553 |
| 1,000 | heavy dimensional filtering | 14.580 | 21.120 |
| 5,000 | all Pareto plus supplied intervals | 256.866 | 331.413 |
| 5,000 | heavy dimensional filtering | 76.697 | 167.580 |

## Evidence policy and empirical profiles

Complete-profile fixtures supply 100 synthetic successful response observations per candidate, solely to measure computation. Incomplete metadata exercises missing-evidence checks rather than silently filling values. The final row combines strict evidence, all diagnostics and bounded optimization.

| Candidates | Shape | Median ms | P95 ms |
|---:|---|---:|---:|
| 466 | incomplete catalog-like metadata | 9.143 | 18.025 |
| 466 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 24.423 | 28.646 |
| 1,000 | incomplete catalog-like metadata | 19.777 | 28.100 |
| 1,000 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 48.945 | 58.460 |
| 5,000 | incomplete catalog-like metadata | 102.533 | 167.276 |
| 5,000 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 210.700 | 248.229 |
| 5,000 | complete assurance plus full diagnostics and 40-model optimizer | 371.524 | 465.118 |

Heavy work exceeds 100 ms. The production client moves large/diagnostic/portfolio jobs to a module worker and cancels stale jobs; it does not promise that every completed result appears within 100 ms. Chart DOM is capped at 800 displayed points with selection retention, and candidate/catalog pages are bounded. Browser message copying, serialization, layout, painting, network, inference and bootstrap resampling are not measured by the tables above.

## Reproduce and audit

```sh
npm run test:engine-performance
```

`tests/engine-performance.json` and `verification/engine-performance.txt` retain all 19 scenarios, signature-aware weight-edit timings and SHA-256 hashes for nine source files. Those source hashes were checked after this run.

A separate native Chromium fixture, `tests/benchmark-browser-engine.py`, measures a real worker's round-trip cost, queued input callback and animation-frame scheduling during full 5,000-candidate diagnostics/portfolio work. It does not render the application chart/table. It is included in CI even if an earlier layout assertion fails.

**V15 native measurements are unavailable in this build environment:** the installed launcher lacks its Chromium binary, and the normal download returned HTTP403. The pending report has no invented records. The V14 remote main-page browser fixture passed, while its lab mobile width check failed and the timing step was skipped; see `verification/native-baseline.json`.

# V14 performance measurements

Measured 12 December 2026 in this execution environment. All fixtures are synthetic computation records, not AI model benchmarks. The stored source hashes match the measured code.

## Core arithmetic and Pareto

| Candidates | Fixture | Full engine median | Full engine P95 | Pareto median | Weight-only median |
| ---: | --- | ---: | ---: | ---: | ---: |
| 466 | mixed | 3.113 ms | 7.652 ms | 0.313 ms | 0.796 ms |
| 466 | all Pareto | 2.497 ms | 6.400 ms | 0.068 ms | 1.021 ms |
| 1,000 | mixed | 4.492 ms | 11.763 ms | 0.569 ms | 2.348 ms |
| 1,000 | all Pareto | 3.137 ms | 14.894 ms | 0.104 ms | 3.220 ms |
| 5,000 | mixed | 21.728 ms | 93.785 ms | 3.751 ms | 7.837 ms |
| 5,000 | all Pareto | 12.779 ms | 17.291 ms | 0.653 ms | 5.848 ms |

Core includes validation, costs, response-time estimates, explanations, hard filtering, weighted scores and exact Pareto. Weight-only timing includes the exact input signature before reusing eligibility/frontier. These baseline rows do not enable the optional evidence policy.

## Heavy diagnostics and allocation search

Three dimension minima, 18 weight scenarios, three objective ablations, interval separation, a knee heuristic, constraint gaps and exhaustive pair/allocation optimization over an explicit 40-model shortlist. The allocation grid is 10%; serial fallback assumption is 10%. Fully eligible fixtures examine 188,760 allocations. Each repetition uses a fresh runner.

| Candidates | Fixture | Eligible | Pipeline median | Pipeline P95 |
| ---: | --- | ---: | ---: | ---: |
| 466 | all Pareto plus supplied intervals | 466 | 181.747 ms | 202.997 ms |
| 466 | heavy dimensional filtering | 47 | 10.320 ms | 12.380 ms |
| 1,000 | all Pareto plus supplied intervals | 1,000 | 176.271 ms | 220.402 ms |
| 1,000 | heavy dimensional filtering | 105 | 17.262 ms | 24.190 ms |
| 5,000 | all Pareto plus supplied intervals | 5,000 | 248.585 ms | 322.540 ms |
| 5,000 | heavy dimensional filtering | 571 | 84.457 ms | 166.185 ms |

## V14 strict evidence policy

These timings include the actual V14 source/date/sample/interval/endpoint/load requirements. Incomplete cards have unknown evidence and do not qualify. The complete fixtures use explicitly synthetic attribution metadata and 100 stored response samples per card. The shared fixture sample array reduces test construction memory only; the engine performs the checks and quantiles for every model. The final row adds full diagnostics and a 40-model optimizer with zero serial fallback (P95 mode).

| Candidates | Fixture | Eligible | Median | P95 |
| ---: | --- | ---: | ---: | ---: |
| 466 | incomplete catalog-like metadata | 0 | 8.644 ms | 15.772 ms |
| 466 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 466 | 24.115 ms | 41.334 ms |
| 1,000 | incomplete catalog-like metadata | 0 | 20.955 ms | 53.419 ms |
| 1,000 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 1,000 | 47.370 ms | 68.561 ms |
| 5,000 | incomplete catalog-like metadata | 0 | 98.809 ms | 154.985 ms |
| 5,000 | complete synthetic assurance metadata plus 100 stored response samples per candidate | 5,000 | 212.960 ms | 278.723 ms |
| 5,000 | complete assurance plus full diagnostics and 40-model optimizer | 5,000 | 379.477 ms | 451.724 ms |

Empirical-profile validation and quantiles are reused within a single evaluated row rather than recomputed by cost/latency and assurance separately. No reuse occurs across different workload/model evidence. Exact input signatures invalidate changed evidence or constraints.

## Conditions and limits

- Runtime: v24.24.0, linux x64, AMD EPYC 9V74 80-Core Processor; container reports 9 logical CPUs.
- Fifteen repetitions after one warm-up. Nearest-rank P95 is the maximum of those fifteen samples, not a stable population-tail estimate or confidence bound.
- Raw values, fixture method and source SHA-256 values are in `tests/engine-performance.json`; the console capture is `verification/engine-performance.txt`.
- Excludes DOM/chart rendering, worker-message copies, browser input handling, network, databases, inference, optional bootstrap resampling and decision compression/hashing.
- Strict evidence and the full optimizer can exceed 100 ms. Large-set work runs in a Worker with superseded-job cancellation; a synchronous fallback is explicitly reported. Worker use does not remove serialization or rendering costs.
- No device-independent sub-100-ms guarantee. Chart/table/catalog caps and progressive rendering are presentation policies, not a measured browser frame-rate guarantee.

## Native-browser measurement

`tests/benchmark-browser-engine.py` is a separately runnable native module-worker fixture. Node computation results above must not be presented as input-to-paint, mobile, accessibility or browser rendering results. Consult `tests/browser-engine-performance.json` and `VERIFICATION.md` for whether a native run actually completed. The prior environment lacked a working Chromium binary; no replacement result is implied by this report.

```sh
node tests/benchmark-engine.mjs tests/engine-performance.json
python tests/benchmark-browser-engine.py tests/browser-engine-performance.json
```

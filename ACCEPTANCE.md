# V12 audit coverage and acceptance

**12 December 2026 · engine 12.0.0 · application 12.0**

This maps every category in the supplied audit to the shipped implementation. “Implemented” describes code and available workflows, not an assurance of upstream model availability, statistically valid data, production certification or a deployment that has already happened. Verification details are in [VERIFICATION.md](VERIFICATION.md).

## 1. Trust and data foundation

| Audit concern | Implementation / where to use it | Boundary |
|---|---|---|
| Quality numbers have no meaning/source | Select → Add evidence / Score & evidence: type, scale, dimension, source, method, date, sample count and interval method. Model editor and full decision artifacts retain these. | Manually supplied claims remain unverified. Missing source/sample/interval information is displayed as missing, not invented. |
| Demo values look like benchmarks | Fresh workspace is empty. Fictional practice models are opt-in; their evidence explicitly says there is no real benchmark, measurement date, sample or interval. Modified demos stay fictional. | Demo arithmetic is useful for learning, not a production recommendation. |
| Real quality is absent | A central Add evidence flow, public historical reference library, comparable-scale selection and evaluation-to-model handoff provide a practical route to real evidence. | A registry does not supply universal task quality. No synthetic quality values are attached to hundreds of models. |
| Pricing provenance and freshness | Catalog and individual model cards retain source URL, observed timestamp, exact upstream record hash, snapshot ID/version and observed price history. | Observation time is not a provider's asserted price-change time. Refresh observes current data; it cannot reconstruct history before installation. |
| Currency, regions, discounts, tiers | Explicit regional pricing profiles and source/date-tagged FX conversion; USD scalar guard; cache/batch rates, discounts and raw conditional tiers retained. | No guessed exchange rate or region. Unsupported applicable conditional tiers leave cost unknown until an explicit reviewed profile/override is applied. |
| Hidden latency assumptions | Exact parametric formula plus measurement/condition metadata. Separate observed-workload mode, with exact scope checks before reuse. | No hidden queue/concurrency performance claim. Wall-clock throughput is not decode speed. |
| Suspicious catalog names | The backend preserves exact upstream names/IDs and sources; it never generates model names or a fixed count. Cache-stale and loading/error states are explicit. | A listing's existence does not prove access or availability. Names are not deemed fictional solely because they look unfamiliar. |

Source implementation: `backend/registry.py`, `backend/provenance.py`, `backend/catalog_history.py`, `assets/research-ui.js`, `data/models.js`, `engine/index.js`.

## 2. Ranking and multi-objective logic

| Audit concern | Implementation / where to use it | Boundary |
|---|---|---|
| Opaque weighted score | Score & evidence shows raw metric, normalization, weight, point contribution and full formula. Candidate table says Weighted score. | Score is a preference fit, not measured quality or probability. |
| Incorrect interpretation of normalization | Formula uses quality/100 and headroom against the user's budget/response limit. Regression tests verify candidate-pool independence. | Rank may change when another model is added; an existing candidate's numerical score does not change just from pool membership. |
| Weight sensitivity | Sensitivity tab varies one weight, preserving the ratio of the other two; each result can be explicitly applied. | All hard filters remain fixed. It is not a model of the user's true utility. |
| No ablation | Leave-one-objective-out results show the winner with each soft objective removed. | Removing a soft objective never removes its hard constraint. |
| Uncertain Pareto frontier | Supplied quality intervals appear on the plot; uncertainty reports show hard-limit crossings and conservative interval dominance when all required intervals exist. | No fabricated frontier confidence band. Interval separation is not significance or a jointly calibrated probability. |
| No dominance explanation | The Pareto tab names dominating candidates and lists exact cost/quality/latency differences. | Excluded/incomplete candidates do not receive a qualified-frontier interpretation. |
| No knee option | Labeled closest-to-ideal compromise heuristic on the current frontier. | This heuristic is pool-dependent and equally weights its three normalized axes; it does not override the user's ranking. |
| No brushing | Shift-drag a 2D region to filter candidate inspection. Brush queries include valid points omitted from the large-set overview. Clear the brush to restore the table. | Filtering the view does not silently change the rankable universe or hard limits. |
| Hard vs soft behavior under-explained | Rejected/missing rows have concrete reasons and no weighted rank. Changing weights reranks only eligible candidates immediately. | An excellent score cannot override a failed hard limit. |

Source: `engine/index.js`, `engine/insights.js`, `charts.js`, `app.js`, `assets/research-ui.js`.

## 3. Workload, spend and latency realism

| Audit concern | Implementation | Boundary |
|---|---|---|
| Only monthly aggregates | Requests/month, extra tool/input tokens per request, prompt P50/P95, output P95 and average response tokens supplement monthly volume. | Distribution summaries do not replace trace-based simulation. |
| Caching, batching and retries | Separate read/write token shares, separate batch rates, extra billed attempts and per-attempt fees. Applicable missing rates block a complete cost estimate. | Cache shares are shares of realtime input tokens, not request-level hit rates. Retry token mix is a declared approximation. |
| Peak QPS/concurrency | Inputs and displayed capacity assumptions; implied in-flight requests from QPS × duration; supplied rate-limit metadata. | No invented provider capacity or queue model. Unknown limits remain unknown; run a representative load test for capacity guarantees. |
| Volume and seasonality | Volume multiplier, ±20% table, cost curves from half to twice baseline and saved scenarios for seasonal workloads. | Quality and speed are held constant in cost curves; no claim that real load preserves them. |
| Total ownership costs | Monthly evaluation, infrastructure, operations and compliance inputs plus amortized fine-tuning. Fixed costs stay fixed during volume scaling and are counted once in a routing plan. | User assumptions, not a provider quote or tax/compliance assessment. |
| Latency dynamics | TTFT + average response tokens / true decode speed + explicitly additional network/queue delay. Observed end-to-end mean is a separate option. | The support example speeds up because average answer length changes 200→100, not because monthly tokens determine one response duration. |
| Measurement reuse | Benchmark metadata retains token distributions, samples, dataset hash, observation time and collection conditions. Accepting a measured mean requires matching all declared workload scope fields. | Scope changes make latency unknown; no automatic extrapolation. Null prompt/load values mean unmeasured, not unlimited capacity. |

Source: `engine/index.js`, `engine/insights.js`, `backend/benchmark.py`, `assets/research-ui.js`, `app.js`.

## 4. Evidence and validation loop

| Audit concern | Implementation | Boundary |
|---|---|---|
| Guests see scaffolding only | Local versioned datasets, import/paste real answers, exact grading, human review, statistics and exports all work without hosted inference. | Guest local reviewer names are self-reported. Browser-only data is not an authenticated team archive. |
| Guest live endpoints gated | Optional `/guest/compare`, clear health-driven limits, explicit run action, spinner/progress, bounded free models and persisted quotas. | Off by default; host must configure a key and enable it. Upstream free availability cannot be guaranteed. No anonymous private benchmark API is exposed. |
| Validate recommendation directly | Recommendation → Validate on selected golden set selects the exact endpoint. It runs when an account/dataset/endpoint is ready, otherwise focuses the missing setup. | It never substitutes an unrelated model or runs fictional demos as real endpoints. |
| Versioned golden sets/lineage | Immutable dataset revisions, IDs, parent/lineage, content hash and creation time; each archive pins its dataset version. | Version numbers alone are not unique across branches; IDs/hashes are authoritative. |
| AI judge bias/calibration | Up to three explicit fixed judge endpoints, actual resolved identities, individual scores/reasons and disagreement ranges; human comparison diagnostics. | Incomplete required ensembles produce no composite grade. Judge agreement is not truth or statistical confidence. |
| Human review and agreement | Blinded local review plus authenticated append-only server ratings, revision conflicts, paired binary agreement and Cohen's kappa. | Human ratings can be wrong. Constant labels can make kappa undefined. |
| Statistical significance and intervals | Seeded case bootstrap for means/paired differences, Wilson intervals for exact proportions, paired win/loss/ties, exact discordance tests and Holm correction. | Failed/missing grades are not zeros. Small or correlated datasets may be misleading; subjective judge means are not labeled significant. |
| Run cost and provider errors | Listed generation estimate before run; planned calls; per-response actual usage when supplied; visible errors, completion counts and elapsed progress. | Estimate excludes unmodeled tools/judging/retries unless declared. Unknown usage is not reported as zero. |

Source: `lab.js`, `assets/lab-research.js`, `backend/datasets.py`, `backend/benchmark.py`, `backend/research_stats.py`, `backend/judge.py`, `backend/guest_access.py`.

## 5. Decision closure and collaboration

| Audit concern | Implementation | Boundary |
|---|---|---|
| Memo lacks exact evidence | Full JSON is now the default scenario export. It includes sanitized model cards, source/measurement metadata, exact inputs, weights, cost components, component scores, eligibility and engine version. Markdown summarizes the decision; CSV exposes candidate results. | Freeform notes must be reviewed for private information. Structured credential/prompt fields are excluded. |
| Shareable locked frontier | Full-evidence URL fragment, content hash verification and recomputation, locked inputs/evidence and explicit Unlock and edit. Large snapshots use JSON. | Link size is bounded. A hash detects changes; it is not an authenticated author's signature. Different engine versions are rejected rather than silently reinterpreted. |
| Team workspace | Scoped team decision/run workspace with owner, editor, reviewer and viewer roles; existing-user membership and immediate revocation. | Personal workspaces/keys/datasets stay personal. This is not simultaneous collaborative editing or organization SSO. |
| Comments and approval | Model/decision comments, independent approval/rejection/needs-changes, service name, timestamps and immutable versions. Authors cannot approve their own decision. | Approval belongs to one version and does not transfer to the next. Database administrators are outside the application's tamper boundary. |
| Audit trail | Application events have an append-only API and hash chain; original artifacts remain available after a revision. | Not a notarized ledger or regulated digital signature. |
| Historical changes | Observed catalog versions and price differences, local quality edits, versioned datasets/decisions and monitoring observations. | No fabricated historical months. A missing listing is not automatically marked deprecated. |
| Multi-scenario comparison | Save up to 12 input sets and compare A/B limits, workload, weights, winner, costs, eligibility and scores against current evidence. | The A/B table shows up to 50 candidates. Capture snapshots to freeze historical evidence. |

Source: `assets/decision-artifact.js`, `assets/review-ui.js`, `backend/review_store.py`, `backend/research_api.py`, `app.js`.

## 6. Scale and operating readiness

| Audit concern | Implementation | Boundary |
|---|---|---|
| No evidence at hundreds/thousands | Reproducible full-engine, Pareto-only and weight-update timings at 466/1,000/5,000 candidates, including an all-frontier case; report includes source hashes and environment. | This runtime's measurements exclude DOM/network/inference. There is no universal sub-100ms guarantee. |
| Quadratic frontier | O(n log n) strict-dominance sweep, checked against exhaustive comparisons, with duplicate/tie/unknown cases. | Evidence validation and diagnostics still have explicit input bounds. |
| Repeated work | Exact input/evidence signatures reuse results or update only weighted ranking when appropriate. | Not a distributed cache; changing evidence/constraints re-evaluates the affected calculation. |
| Large DOM | Chart overview cap of 800 representative points, selected point retained, full brushable positions; candidate table pagination, sorting/filtering/columns. Workspace cap 5,000. | The chart visibly discloses its cap; it is not a plot of every point simultaneously. |
| Versioning/deprecation | Upstream record hash/version, last seen, expiration/lifecycle fields and known availability hard failure. | Absence means not seen, not confirmed deprecation. Availability cannot be “relaxed” into a live endpoint. |
| Rate limits/quotas | Supplied metadata, explicit unknown capacity, call planning, fixed free-only limits, guest/per-account/global quota checks and readable errors. | Provider rate limits may differ and are not inferred from pricing. Quota durability needs persistent storage. |
| Zero results | Distinct unknown-vs-failed evidence, exact constraint gaps, structured review/apply suggestions and missing-evidence actions. | No automatic weakening of user hard limits or suppression of unavailable candidates. |
| Deployability | Same-origin app, pinned backend dependencies, single-worker startup, Render examples, backup/restore guide and current CI. | Single-instance SQLite beta. Real hosting, persistence, proxy/TLS and upstream smoke tests remain deployment gates. |

Source: [PERFORMANCE.md](PERFORMANCE.md), `tests/benchmark-engine.mjs`, `engine/index.js`, `engine/insights.js`, `charts.js`, [DEPLOYMENT.md](DEPLOYMENT.md).

## 7. UX and interaction polish

| Audit concern | Implementation | Verification limit |
|---|---|---|
| Dense three-column interface | Existing desktop layout retained; diagnostic tabs avoid displaying every advanced table at once. Responsive columns, stacked sections, mobile constraints toggle and contained table scrolling. | Native rendered layout/contrast still need browser-enabled CI/manual review. |
| Weak chart feedback | Selected point/row/card updates, exact constraint violation tooltips, visible unknowns, keyboard focus and selection. | DOM behavior passes; screen-reader/browser audit is not certified. |
| 3D is just an unexplained projection | Labeled 3D projection with drag rotation, keyboard-accessible orbit/reset buttons and axis descriptions. | It is a lightweight projection, not a WebGL scene or a scientific depth measurement. |
| Loading and run feedback | Catalog loading/retry states, guest health limits, model placeholders, elapsed progress and per-model failures. | Real network timing and free endpoint availability depend on the deployment/provider. |
| Onboarding noise | No automatic welcome banner; Help owns the optional spotlight tour. Explicit example application collapses the example summary. | No analytics or involuntary overwrite of user inputs. |
| Dark/light and animation | Existing approved themes, focus styles, restrained loading/transition motion and reduced-motion handling extended to new views. | No claim of a new visual redesign or completed WCAG contrast certification. |

Source: `index.html`, `app.js`, `assets/research.css`, `assets/onboarding.js`, `lab.css`, `charts.js`.

## 8. Advanced capabilities and integrations

| Audit concern | Shipped scope | What is not silently implied |
|---|---|---|
| Portfolio optimization / 70–30 routing | Two-model traffic-share and serial-fallback planning, fixed-cost accounting, mean/worst-path timing, budget checks and exact disabled plan export. | No learned optimizer or proof of aggregate routed quality. User shares are planning choices. Production traffic is not switched by exporting a plan. |
| Internal evaluation harnesses | Generic JSONL and explicit Promptfoo provider/assertion exports; human-only datasets cannot be exported as automatically passing tests. | External tools make their own calls using configured keys. Their assertion semantics must be reviewed. |
| Feature flags / cost platforms | Disabled versioned routing policy with evidence hash, portable decisions/CSV, authenticated monitoring ingestion with idempotent external IDs. | No unconfigured LaunchDarkly, router or observability account is modified. Native adapters require choosing the target platform. |
| Provider key management | Account-scoped encrypted OpenRouter keys, masked status/deletion and cleared input fields; server encryption secret required. | Direct native credentials for every vendor and managed KMS are not implemented. Built-in inference remains free-only. |
| Spend alerts | Monthly known usage, unknown-cost attempts, per-model totals and user alert threshold. | Not a hard cap, provider bill reconciliation or monitoring of usage outside this application. |
| Continuous monitoring | Source/scale-scoped observations, descriptive baseline/recent reports and alert thresholds; plan-by-default CLI can run a bounded benchmark through cron/Task Scheduler. | A schedule is not installed without operator setup. Threshold alerts are not statistical drift proof or causal attribution. |
| Governance model cards | Editable license, region/residency, safety, bias, red-team/review status, source/date, version and team approval record. | Claims remain user-supplied. The app does not conduct a red team, legal review or compliance certification. |

These are real workflows and integration contracts, with the target-specific and research limitations exposed. They are not represented as a complete enterprise inference platform.

## 9. Scientific method and quality dimensions

| Audit concern | Implementation | Boundary |
|---|---|---|
| No public scoring method | Versioned [METHODOLOGY.md](METHODOLOGY.md) and public `/methodology.html`, exact formulas, assumptions, missingness, methods and primary references. | Documentation, not a peer-reviewed paper. |
| No standard benchmark connection | Source-linked publisher reference library, preserved upstream benchmark metadata, named metric/dataset/version and per-dimension evidence import. | No automatic mixing of MMLU, HumanEval, Elo or internal rubric scales into a “universal intelligence” score. |
| One-dimensional quality | Overall, reasoning, coding, instruction-following and safety dimensions; selection names the relevant dimension/scale. | Dimensions are not averaged. Missing selected-dimension evidence excludes the candidate even if overall quality exists. |
| Uncalibrated judge score | Human calibration and inter-rater diagnostics, actual fixed judge identities, individual reasons and disagreement. | Calibration is diagnostic; no automatic conversion to objective accuracy. |
| No rigor for comparisons | Paired case statistics, sample/completion counts, intervals and multiplicity correction for exact paired tests. | Representativeness, leakage, correlation, repeated-run variability and judge bias require study design beyond a formula. |

## Release gates that remain external

- Native Chromium rendering/accessibility checks are configured but could not run here: the normal browser download returned HTTP 403 and no usable binary was installed. No alternative mirror or restriction bypass was attempted.
- No actual provider key, paid call, hosted deployment, purchase, scheduled job or production router activation was performed.
- Run the included CI browser gates, verify your durable deployment and execute a small permitted provider smoke test before inviting real users.
- Keep the distinctions above visible: evidence unknown is not zero; a simulation is not a deployed policy; a hash is not a signature; measured engine timing is not a whole-product SLA.

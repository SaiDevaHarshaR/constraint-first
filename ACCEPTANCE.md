# V14 audit closure and acceptance

**12 December 2026 · app 14.0 · engine 14.0.0**

This checklist covers every item in the latest eight-part audit, with the implementation, where to exercise it and the remaining evidence/environment boundary. A shipped feature is not a claim that unavailable upstream measurements, private credentials or production hosting have been supplied.

## V14 changes against the remaining blockers

| Blocker | New implementation | Proof / remaining limit |
|---|---|---|
| Evidence may look complete without meeting a meaningful standard | Explore/Strict checklist with explicit source/date/sample/interval/endpoint/load requirements and actionable failures; optional conservative bounds; immutable policy included in decision artifacts. | Client policy fixtures exercise missing, stale and incompatible evidence. A user-supplied source remains a claim; no new public benchmarks or provider measurements are fabricated. |
| One review or supplied aggregate statistics could overstate assurance | Versioned service governance; default two independent approvals for decision and policy; active objections veto; recomputed exact grades, intervals, distinct-case counts, age and optional P95 from archived evidence. | Backend tests reject fake aggregate readiness, repeated-case inflation, stale/unknown imported observation time, invalid intervals and inadequate timing samples. Existing services retain explicit legacy settings until revised. |
| Audit history and operational readiness are hard to assess | SQL append-only triggers, full scoped hash-chain check/export and independently retained checkpoints; Workspace readiness separates configured controls from verified state. | Tamper/checkpoint and team-isolation tests pass. This is not administrator-proof storage, external notarization or hosting certification. |
| Spend rules only describe per-call costs | Actual cumulative monthly/rolling-24-hour USD rules, idempotent ingestion, persisted alert/recovery episodes, missing-data states and worker heartbeat/errors. | Window/threshold/recovery tests pass. Unreported charges are outside the ledger; no billing-provider reconciliation is claimed. |
| Published routing stops at a configuration file | 60-second policy expiry, validated adapter output, deterministic share consumer and one explicitly retryable pinned fallback through the caller's transport. | Expiry/hash/pin/gate/routing/fallback tests pass. The operator still integrates transport and refresh; no external traffic is silently switched. |
| Validation sample requirements exceed hidden limits | UI reads configured job cap; server remaining-quota preflight; optional account and benchmark cap overrides; exact shortlist/dataset/decision handoff and 200-case visual editor. | Defaults remain account 12 / existing Pro 24 / job 24 / global 40. Two ×30 exact cases requires an explicit 60-call allowance and available free endpoints; judges and latency sample requirements are additional. |

The V14 backend suite passed **122 tests** with mocked providers; the retained log is `verification/backend-tests.txt`. See [VERIFICATION.md](VERIFICATION.md) for the release's complete JavaScript, DOM, performance and native-browser evidence. No new live model calls, paid operations, external notifications or deployment were performed to obtain these offline results.

## 1. Trust and data provenance

| Requested closure | Shipped implementation / where to use it | Explicit boundary |
|---|---|---|
| Meaningful quality evidence for real models | Select → Evidence workspace: source-backed historical publisher results for four exact checkpoint families, named benchmark choice, one-click attachment, source URL, publisher/publication date, review date and endpoint-match caveat. Golden-set and manually sourced scores are editable and retain type/scale/method. | A complete public catalog does not imply benchmark coverage. No invented score or confidence interval is attached to unmeasured models. The bundled pack is a historical publisher comparison, not independent verification of a current hosted route. |
| Enforce evidence completeness | The recorded calculator policy checks each required quality dimension, the chosen latency statistic and applicable pricing. Strict defaults require quality n≥30, age≤180 days, confidence≥95% compatible interval and exact endpoint; latency n≥100, age≤30 days and matching endpoint/load; pricing source/date within 7 days. | These are configurable checks, not automatic verification or universal scientific thresholds. Explore mode exposes failures while preserving exploratory analysis. |
| Demo provenance | Demos are opt-in arithmetic fixtures; identity/evidence text says the values are fictional. Edited demos remain fictional and are excluded from mixed real recommendations. | Fake values cannot acquire a real sampling interval or measurement date. |
| Per-model price provenance | Source, retrieval time, record hash, catalog version, raw pricing and observed history. Provider evidence endpoint adds route identity, quantization, current returned rates and native performance percentiles. | Retrieval time is not the provider's measurement/price-change timestamp. A public listing does not certify uptime or identity. |
| Regional/tier/currency variation | Explicit pricing profiles with region/tier/source/date and recorded FX conversion. Applicable cache/batch rates remain unknown until supplied. Conditional route overrides require manual profile review. | No undocumented discount, currency conversion or region inferred. |
| Latency provenance | Raw response samples, attempt failures, token lengths, requested/effective identity, source/time and load/network conditions; measured scope is accepted explicitly. Provider TTFT/whole-response TPS retained separately. | Whole-response TPS is not decode speed. P90/P99 are not used to invent P95. |
| Credible catalog names/counts | Fetch exact provider response, retain upstream IDs/names/hash, display observed timestamp and freshness, progressive listing load. No generated “real” names or fixed 466 count. | Unfamiliar names are not renamed or called fictional without evidence; listing availability still needs a live call. |

Source: `backend/registry.py`, `backend/endpoint_evidence.py`, `data/publisher-evidence.js`, `assets/workbench.js`, `assets/decision-artifact.js`.

## 2. Decision records beyond local drafts

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Server-side immutable records | Account/team scoped snapshots, append-only SQL controls and revisions, exact inputs/model evidence, result components, hashes and engine version. V12/V13 use frozen verifiers. Full scoped audit chain verification/export supports independent retained checkpoints. | A database administrator can drop triggers or rebuild storage; hashes are not notarized signatures. |
| Full team history and comments | Decisions → Records: scoped server history, model/decision comments, audit events, membership and role management. | Identity is intentionally required for private data and attributed actions. Guests retain full local files/links and imported-answer analysis. |
| Independent approvals | New service policy requires two distinct eligible people other than the author to approve both decision and policy. Latest vote per person counts once; active objections veto. Review does not transfer to a revision or survive revoked authorization. | Service thresholds are explicitly configurable. Older services carry marked legacy governance; anonymous users cannot approve private records. |
| Decision-to-validation path | Recommendation/shortlist handoff preserves all selected exact models, pins, dataset identity/version and decision hash/ID. Return-to-evidence applies the reviewed measured results. | Run remains explicit; unavailable fixed endpoints route to the supplied-output workflow, not a fabricated answer. |

## 3. Cost and latency realism

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Interactive cache/batch/retry controls | Visible sliders/numeric fields in the constraint workflow. Inputs trigger full re-analysis. Cache is realtime input-token share; batch applies separately. | Missing applicable rates make cost unknown. Zero means excluded, not free ownership. |
| Concurrency/peak load controls | Visible planning inputs, recorded probe target/observed load and concurrency, exact stratum matching. | Target QPS and a concurrency cap are not measured sustained capacity or concurrent-user certification. |
| Advanced cost line items | Tool/prompt overhead, per-attempt fees, retries, negotiated discounts, volume scaling, monthly eval/infra/compliance/operations and fine-tuning amortization; explicit regional/FX profiles. | Values are supplied by the user/provider. Filling them with guessed nonzero amounts would reduce accuracy. |
| P50/P95 distributions | Bounded probe/import → empirical nearest-rank quantiles with sample/attempt/failure counts, conditions and exact workload reuse. Select can enforce mean, P50 or P95. | Tail estimates from small samples are labeled weak; failures are not quietly counted as fast responses. |
| Load-dependent modeling | Explicitly accepted M/M/c queue scenario from service-only samples that exclude network/queue. Arrival rate and service slots must agree with declared planning load; unstable load is rejected. | This is an assumption-based mean, not learned provider behavior. Tail percentiles are not inferred from queue means. |
| Statistical latency uncertainty | Seeded resampling of stored successful response samples, recorded statistic/seed/repetitions/confidence and warnings. | IID/descriptive bootstrap assumptions, small tails and excluded failures are shown. No production SLA follows from the interval. |

## 4. Evaluation and validation loop

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Seamless exact-model validation | Select/Decision handoff stages the exact shortlist, pins, evidence, dataset and decision linkage. Focused review applies quality and optionally an explicitly accepted observed workload directly back to Select. | Data and API access still have to exist. Fictional or variable-router identities cannot masquerade as a fixed benchmark. |
| Useful guest evaluations | Versioned local datasets, prompts, expected answers, supplied-answer fields/imports, exact matching, human review, statistics, exports and evidence application. | Guest names are self-reported; local storage is not private server persistence. |
| Live guest path | Host-configured bounded free-endpoint trial; clear disabled/limited states, estimated generation charge, call count and progress. | Off by default; needs a host key, operator choice and available free endpoints. Private full benchmark/jobs stay protected. |
| Confidence and significance | Wilson intervals for exact proportions; seeded bootstrap for means/paired differences; paired sample sizes; win/loss/ties; exact paired tests with Holm correction only where justified. | Scores from failed/missing outputs are not zero. Subjective grades and tiny/correlated sets do not become significant accuracy claims. |
| Multi-judge/human agreement | Fixed judge identities and individual scores, disagreement, incomplete-ensemble failure, human review revisions, Cohen's kappa on eligible paired binary labels, calibration diagnostics. | Agreement is not truth; constant labels can make kappa undefined. |
| External harness evidence | Promptfoo and saved lm-eval generation imports, native JSONL, existing exports and explicit imported/unverified provenance. | Imported configuration/keys are discarded. Likelihood arrays or aggregate reports are not invented model answers. |
| True measurement freshness | Imported archives preserve explicit `measurement_observed_at`; archive/import/review time is separate. Human-derived results retain the original observation time. Strict service gates reject unknown dates even if imports are explicitly allowed. | A declared date is still a source claim; importing a file does not attest when a provider executed it. |

Source: `lab.js`, `assets/lab-research.js`, `backend/measurement_api.py`, `backend/research_stats.py`, `backend/research_api.py`.

## 5. Collaboration, ownership and history

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Service ownership | Decisions → Services & approvals creates a team service with an eligible owner and authorized ownership transfer. | Team owner/editor/reviewer permissions remain distinct. |
| Enforced approval gates | Policy binds decision, benchmark archive, model pins, human revisions and immutable governance. Activation rechecks current quorums/objections, run integrity/completion, source, measurement age, distinct cases, recomputed interval and optional P95, audit chain, catalog freshness and ownership. | New service defaults: n≥20, measurement age≤30 days, quality lower bound≥80/100, interval width≤25, catalog age≤1 day; imported runs disabled. These are recorded organizational policy, not provider certification. |
| Historical change tracking | Catalog changed-card history, observed price differences, immutable decision/run history and source/scale-grouped observations. | No history before the first observation is invented. |
| Continuous monitoring | Durable schedules, enable/pause/run-once, leases/restart recovery, missed-tick coalescing, history and heartbeat/error state. Rules evaluate on ingestion and every minute when the worker is enabled, without inference for rule evaluation. | Needs an awake single-process host, durable disk and `SCHEDULER_ENABLED=1`; provider-call schedules also require explicit enablement. |
| Reviewable alert handling | Cumulative observed USD/month or rolling 24 hours, source/scale-isolated quality/latency rules, persisted episodes, audited acknowledgment and observed recovery. Missing data does not resolve an alert; capacity limits are explicit. | Unreported spend is unknown. Threshold crossings are not causal/statistically calibrated drift; no external messaging is sent. |

## 6. Scale and production hardening

| Requested closure | Shipped implementation | Measured/operational boundary |
|---|---|---|
| Hundreds/thousands of models | O(n log n) strict Pareto and interval sweeps, calculation cache, worker for large sets, capped chart DOM and paginated table/catalog. Up to 5,000 model cards. | Bounds are deliberate; no “infinite catalog” claim. |
| Responsive heavy analysis | Worker client debounces, terminates superseded work and ignores late results. The UI suspends old recommendations while updating. Diagnostic messages keep bounded top-rank lists with disclosed totals. | Full worst-case diagnostics + allocation search exceed 100 ms in measured tests. Worker execution is the responsiveness strategy, not proof of every device's frame latency. |
| Reproducible performance evidence | Core and full-pipeline timing reports include 466/1,000/5,000 fixtures, all-Pareto and heavy-filter cases, actual environment/source hashes and repetitions. | Local V14 native worker-interaction timing remains a deployment/CI gate. Inspection of the existing public V13 page is not a V14 test. |
| Progressive loading | Catalog initially renders 75 matches, then explicit next-page batches. Table renders 25; chart overview discloses its 800-point cap while full brushing retains valid points. | Metadata fetch itself depends on provider/host latency. |
| Version pinning/deprecation | Exact card version/hash, observed availability, explicit expiry/retirement handling, server pin validation and publication gates. | A missing listing is not automatic proof of deprecation. A catalog hash pins metadata, not immutable vendor weights. |
| Freshness policy | `/models/freshness`, provider observation TTL, explicit stale states, optional catalog schedules and maximum-age policy gates. | Freshness is a configured observation policy, not an upstream SLA or promise that a sleeping host polls. |
| Quotas and security | Auth/scope checks, free-only guards, persisted counters, remaining-quota preflight, operator-configured account/job caps, encryption, scoped hash-only tokens and private-path protection. Defaults remain unchanged; the UI reads the effective job cap. | Single-process SQLite deployment. Provider caps can be lower; preflight is not a reservation or horizontally scaled quota infrastructure. |
| Visible production status | Authenticated Workspace readiness reports scoped evidence/audit/publication/quota/monitoring checks and `production_certified=false`; deployment-dependent checks stay unverified. | Writable storage does not establish durability. Actual HTTPS/session, backup/restore, uptime and provider checks must happen on the intended host. |

## 7. UX, accessibility and partial states

| Requested closure | Shipped change | Verification boundary |
|---|---|---|
| Reduce dense first-time interface | Essential/Advanced modes; four-step Import/Evidence/Validate/Decide strip; deeper analyses tabbed; Decisions separates Records, Services, Monitoring and Integrations. | User can explicitly expand technical detail; no automatic inference starts. |
| Helpful partial evidence | Direct Resolve evidence gaps → source/quality/provider/timing workspace, strict policy failures with corrective actions, missing rates/scales explained and measurement CTAs. | Unknown metrics remain unranked. A calculable point estimate can still fail Strict evidence requirements; Explore mode labels this distinction. |
| Responsive behavior | Stacked mobile workflow/scenario cards, constraint collapse, contained table overflow, wrapping metadata and sensible control widths. | Native overlap/contrast/touch review is not represented as completed here. |
| Keyboard/screen-reader behavior | Labels, tab/tabpanel relationships, arrow-key tabs, chart selection/orbit controls, focus rings, live statuses and table alternatives. | Automated DOM behavior is tested; a full real screen-reader/WCAG certification still requires the target browser/user agents. |
| Visible running/error states | Catalog spinner, worker updating state, probe/benchmark progress, cancellation, per-attempt failures and operations status. | Real providers can fail; failure is not hidden as success. |
| Onboarding noise | Help owns the optional spotlight tour. Demos/examples are explicit and dismissed/applied states persist. | No forced welcome modal or involuntary demo reset. |

## 8. Advanced capabilities

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| True scenario comparison | Editable A/B budget, quality dimension/scale, quality minimum, response limit/length, context, openness, volume multiplier and priorities; shared current evidence; live winners/costs/eligibility and explicit Apply. Saved scenario diff remains available. | Compare snapshots for historical evidence. Altering a measured workload may correctly make latency unknown. |
| Portfolio recommendations | Exhaustive pair/allocation search across an explicit reviewed set of up to 40 models and two declared workload classes. Separate per-class quality minima, serial fallback, fixed costs once, alternatives, single-model baseline and exported full search evidence. | Optimal only within the declared grid/search scope; no invented aggregate routed quality or automatic traffic classifier. |
| Fallback logic | Planned fallback is fully billed and checked. The opt-in runtime checks policy hashes/pins/valid server gates/60-second expiry, assigns stable traffic shares, and executes one fallback only after an explicit retryable failure from the caller's transport. | Percentiles cannot be added to manufacture fallback P95. Consumer transport/telemetry and refreshing before expiry still require application integration. |
| Post-decision observation | Durable monitoring rules/schedules, source/scale-consistent measurements, cumulative spend, run/worker health, alert acknowledgment and recovery history. | Needs host setup and reported observations; no prompt is sent on an unenabled schedule. |
| Internal platform integration | Authenticated policy/metrics/observation CLI, expiring runtime consumer, Prometheus format, idempotent observation API, scoped tokens, Promptfoo/lm-eval adapters and JSON/CSV/Markdown. | No unconfigured LaunchDarkly, Grafana, provider console or compliance account is modified. Integration uses the chosen consumer's transport and secret management. |
| Multiple quality axes | Separate per-dimension evidence and simultaneous hard minima, chosen ranking axis, custom named dimensions, explicit compatible scales and preserved artifacts. | No averaging safety, coding, reasoning or Elo into an ungrounded universal quality number. |

## Release gates outside this source change

1. V14 native browser rendering, mobile/touch, interaction timing and screen-reader checks. Local Chromium was unavailable; the existing hosted V13 page was inspected separately. Included fixtures/CI are not fabricated V14 screenshots or a full accessibility certification.
2. Deploy the reviewed V14 source to the intended host and verify persistent storage restart/restore, HTTPS/cookies, account isolation and the default three-person approval workflow. Render free ephemeral storage is for disposable trials; durable team use needs an awake host with persistent disk and one process.
3. A small explicit provider smoke test using the operator's key; public listing is not endpoint availability.
4. Enable monitoring and connect the application-side policy consumer deliberately. Verify 60-second expiry and retained audit checkpoints. No schedules, live traffic, paid calls, accounts or external communications were activated in preparing this release.

These boundaries are retained in the product and documentation because they make decisions auditable. They are not replaced with invented data or an unqualified “production-ready” claim.

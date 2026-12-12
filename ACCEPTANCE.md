# V13 audit closure and acceptance

**12 December 2026 · app 13.0 · engine 13.0.0**

This checklist covers every item in the latest eight-part audit, with the implementation, where to exercise it and the remaining evidence/environment boundary. A shipped feature is not a claim that unavailable upstream measurements, private credentials or production hosting have been supplied.

## 1. Trust and data provenance

| Requested closure | Shipped implementation / where to use it | Explicit boundary |
|---|---|---|
| Meaningful quality evidence for real models | Select → Evidence workspace: source-backed historical publisher results for four exact checkpoint families, named benchmark choice, one-click attachment, source URL, publisher/publication date, review date and endpoint-match caveat. Golden-set and manually sourced scores are editable and retain type/scale/method. | A complete public catalog does not imply benchmark coverage. No invented score or confidence interval is attached to unmeasured models. The bundled pack is a historical publisher comparison, not independent verification of a current hosted route. |
| Demo provenance | Demos are opt-in arithmetic fixtures; identity/evidence text says the values are fictional. Edited demos remain fictional and are excluded from mixed real recommendations. | Fake values cannot acquire a real sampling interval or measurement date. |
| Per-model price provenance | Source, retrieval time, record hash, catalog version, raw pricing and observed history. Provider evidence endpoint adds route identity, quantization, current returned rates and native performance percentiles. | Retrieval time is not the provider's measurement/price-change timestamp. A public listing does not certify uptime or identity. |
| Regional/tier/currency variation | Explicit pricing profiles with region/tier/source/date and recorded FX conversion. Applicable cache/batch rates remain unknown until supplied. Conditional route overrides require manual profile review. | No undocumented discount, currency conversion or region inferred. |
| Latency provenance | Raw response samples, attempt failures, token lengths, requested/effective identity, source/time and load/network conditions; measured scope is accepted explicitly. Provider TTFT/whole-response TPS retained separately. | Whole-response TPS is not decode speed. P90/P99 are not used to invent P95. |
| Credible catalog names/counts | Fetch exact provider response, retain upstream IDs/names/hash, display observed timestamp and freshness, progressive listing load. No generated “real” names or fixed 466 count. | Unfamiliar names are not renamed or called fictional without evidence; listing availability still needs a live call. |

Source: `backend/registry.py`, `backend/endpoint_evidence.py`, `data/publisher-evidence.js`, `assets/workbench.js`, `assets/decision-artifact.js`.

## 2. Decision records beyond local drafts

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Server-side immutable records | Account/team scoped snapshots, append-only versions, exact inputs/model evidence, result components, hashes and engine version. V12 is replayed with a frozen V12 implementation. | An application administrator can alter the database; hashes are not notarized signatures. |
| Full team history and comments | Decisions → Records: scoped server history, model/decision comments, audit events, membership and role management. | Identity is intentionally required for private data and attributed actions. Guests retain full local files/links and imported-answer analysis. |
| Independent approvals | A separate current reviewer/owner approves the exact record. Review does not transfer to a later version or survive revoked authorization. | Anonymous users cannot approve another person's private decision. This is an access boundary, not an unfinished guest feature. |
| Decision-to-validation path | “Validate this exact recommendation” passes the model, evidence and decision hash/ID into the validation workspace without choosing a different endpoint. | Run remains explicit; unavailable fixed endpoints route to the supplied-output workflow, not a fabricated answer. |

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
| Seamless exact-model validation | Select/Decision handoff stages endpoint, evidence, dataset and decision linkage. Focused result review applies quality and optionally an explicitly accepted observed workload directly back to Select. | Data and API access still have to exist. Fictional or variable-router identities cannot masquerade as a fixed benchmark. |
| Useful guest evaluations | Versioned local datasets, prompts, expected answers, supplied-answer fields/imports, exact matching, human review, statistics, exports and evidence application. | Guest names are self-reported; local storage is not private server persistence. |
| Live guest path | Host-configured bounded free-endpoint trial; clear disabled/limited states, estimated generation charge, call count and progress. | Off by default; needs a host key, operator choice and available free endpoints. Private full benchmark/jobs stay protected. |
| Confidence and significance | Wilson intervals for exact proportions; seeded bootstrap for means/paired differences; paired sample sizes; win/loss/ties; exact paired tests with Holm correction only where justified. | Scores from failed/missing outputs are not zero. Subjective grades and tiny/correlated sets do not become significant accuracy claims. |
| Multi-judge/human agreement | Fixed judge identities and individual scores, disagreement, incomplete-ensemble failure, human review revisions, Cohen's kappa on eligible paired binary labels, calibration diagnostics. | Agreement is not truth; constant labels can make kappa undefined. |
| External harness evidence | Promptfoo and saved lm-eval generation imports, native JSONL, existing exports and explicit imported/unverified provenance. | Imported configuration/keys are discarded. Likelihood arrays or aggregate reports are not invented model answers. |

Source: `lab.js`, `assets/lab-research.js`, `backend/measurement_api.py`, `backend/research_stats.py`, `backend/research_api.py`.

## 5. Collaboration, ownership and history

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| Service ownership | Decisions → Services & approvals creates a team service with an eligible owner and authorized ownership transfer. | Team owner/editor/reviewer permissions remain distinct. |
| Enforced approval gates | Policy binds exact decision, benchmark archive, model pins and frozen human review revisions. Activation checks independent decision/policy approval, reviewer eligibility, run integrity/completion, fresh pins and service ownership. | Activation publishes configuration; your consuming service must fetch and enforce it. It does not silently switch external traffic. |
| Historical change tracking | Catalog changed-card history, observed price differences, immutable decision/run history and source/scale-grouped observations. | No history before the first observation is invented. |
| Continuous monitoring | Durable schedules, enable/pause/run-once, leases, restart recovery, missed-tick coalescing, stored run history, threshold rules and alert inbox. | Needs an awake single-instance host, durable disk and `SCHEDULER_ENABLED=1`, plus each schedule enabled. |
| Reviewable alert handling | Rule thresholds/minimum samples/windows, scoped alerts and audited acknowledgements. Failures remain visible. | Alerts describe threshold crossings, not causal or statistically calibrated drift. No unrequested external messaging. |

## 6. Scale and production hardening

| Requested closure | Shipped implementation | Measured/operational boundary |
|---|---|---|
| Hundreds/thousands of models | O(n log n) strict Pareto and interval sweeps, calculation cache, worker for large sets, capped chart DOM and paginated table/catalog. Up to 5,000 model cards. | Bounds are deliberate; no “infinite catalog” claim. |
| Responsive heavy analysis | Worker client debounces, terminates superseded work and ignores late results. The UI suspends old recommendations while updating. Diagnostic messages keep bounded top-rank lists with disclosed totals. | Full worst-case diagnostics + allocation search exceed 100 ms in measured tests. Worker execution is the responsiveness strategy, not proof of every device's frame latency. |
| Reproducible performance evidence | Core and full-pipeline timing reports include 466/1,000/5,000 fixtures, all-Pareto and heavy-filter cases, actual environment/source hashes and repetitions. | Native browser interaction timing could not be run here. It remains a deployment/CI gate. |
| Progressive loading | Catalog initially renders 75 matches, then explicit next-page batches. Table renders 25; chart overview discloses its 800-point cap while full brushing retains valid points. | Metadata fetch itself depends on provider/host latency. |
| Version pinning/deprecation | Exact card version/hash, observed availability, explicit expiry/retirement handling, server pin validation and publication gates. | A missing listing is not automatic proof of deprecation. A catalog hash pins metadata, not immutable vendor weights. |
| Freshness policy | `/models/freshness`, provider observation TTL, explicit stale states, optional catalog schedules and maximum-age policy gates. | Freshness is a configured observation policy, not an upstream SLA or promise that a sleeping host polls. |
| Quotas and security | Auth/scope checks, free-only model guards, bounded probe/benchmark calls, persisted quota counters, key encryption, scoped hash-only integration tokens and private-path protection. | Single-process SQLite deployment; not horizontally scaled enterprise infrastructure or an independent security certification. |

## 7. UX, accessibility and partial states

| Requested closure | Shipped change | Verification boundary |
|---|---|---|
| Reduce dense first-time interface | Essential/Advanced modes; four-step Import/Evidence/Validate/Decide strip; deeper analyses tabbed; Decisions separates Records, Services, Monitoring and Integrations. | User can explicitly expand technical detail; no automatic inference starts. |
| Helpful partial evidence | Direct Resolve evidence gaps → source/quality/provider/timing workspace, missing rates/scales explained, real measurement CTAs and no invented defaults. | A model remains unranked until every required metric is supported. |
| Responsive behavior | Stacked mobile workflow/scenario cards, constraint collapse, contained table overflow, wrapping metadata and sensible control widths. | Native overlap/contrast/touch review is not represented as completed here. |
| Keyboard/screen-reader behavior | Labels, tab/tabpanel relationships, arrow-key tabs, chart selection/orbit controls, focus rings, live statuses and table alternatives. | Automated DOM behavior is tested; a full real screen-reader/WCAG certification still requires the target browser/user agents. |
| Visible running/error states | Catalog spinner, worker updating state, probe/benchmark progress, cancellation, per-attempt failures and operations status. | Real providers can fail; failure is not hidden as success. |
| Onboarding noise | Help owns the optional spotlight tour. Demos/examples are explicit and dismissed/applied states persist. | No forced welcome modal or involuntary demo reset. |

## 8. Advanced capabilities

| Requested closure | Shipped implementation | Explicit boundary |
|---|---|---|
| True scenario comparison | Editable A/B budget, quality dimension/scale, quality minimum, response limit/length, context, openness, volume multiplier and priorities; shared current evidence; live winners/costs/eligibility and explicit Apply. Saved scenario diff remains available. | Compare snapshots for historical evidence. Altering a measured workload may correctly make latency unknown. |
| Portfolio recommendations | Exhaustive pair/allocation search across an explicit reviewed set of up to 40 models and two declared workload classes. Separate per-class quality minima, serial fallback, fixed costs once, alternatives, single-model baseline and exported full search evidence. | Optimal only within the declared grid/search scope; no invented aggregate routed quality or automatic traffic classifier. |
| Fallback logic | Planned serial fallback is fully billed and checked; approved service policy supports explicit fallback model; existing live route remains a separate bounded call path. | Percentiles cannot be added to manufacture a fallback P95. A consuming application implements actual failure triggers/traffic enforcement. |
| Post-decision observation | Durable monitoring rules/schedules, source/scale-consistent measurements, run history and acknowledged alerts. | Needs host setup; no private prompt sent on an unenabled schedule. |
| Internal platform integration | Runnable authenticated policy/metrics/observation CLI; Prometheus format; idempotent observation API; scoped expiring tokens; Promptfoo/lm-eval evidence adapters and JSON/CSV/Markdown. | No unconfigured LaunchDarkly, Grafana, vendor console or compliance account is modified. The pull/ingestion contract is ready for a selected consumer. |
| Multiple quality axes | Separate per-dimension evidence and simultaneous hard minima, chosen ranking axis, custom named dimensions, explicit compatible scales and preserved artifacts. | No averaging safety, coding, reasoning or Elo into an ungrounded universal quality number. |

## Release gates outside this source change

1. Native browser rendering, mobile/touch and screen-reader checks. Normal Chromium installation failed in this environment; the included fixtures and CI are the handoff, not fabricated screenshots.
2. Actual hosting credentials/URL, persistent storage restart/restore, HTTPS/cookies and at least two invited account checks on that host.
3. A small explicit provider smoke test using the operator's key; public listing is not endpoint availability.
4. Enable monitoring and connect the application-side policy consumer deliberately. No schedules, live traffic, paid calls, accounts or external communications were activated in preparing this release.

These boundaries are retained in the product and documentation because they make decisions auditable. They are not replaced with invented data or an unqualified “production-ready” claim.

# V15 — implementation and acceptance of the eight blockers

**12 December 2026 · application/API 15.0 · deterministic artifact engine 14.0.0**

The numerical engine version is retained because its computation did not change. V15 adds data, connected workflows and operations. Old artifacts remain reproducible. This document separates implemented functionality from observations the operator must supply.

| User blocker | Concrete implementation and entry | Verification / boundary |
|---|---|---|
| **1. Evidence quality** | Public benchmark library, fixed-source refresh/cache, bundled raw Aider data/license, exact reviewed mappings, original dates/settings/counts, conditional computed intervals, source revision/hash retained in portable artifacts. Provider observations retain tier and route identity. Select has direct evidence actions. | Rebuild/hash, mapping, counts, intervals, stale-cache and guest API tests. Historical coding evidence is provisional; no new family score, current endpoint equivalence or speed is invented. Your representative golden set supplies task quality. |
| **2. Decision governance** | Authenticated team history, append-only decisions/comments/votes/governance, assigned owners, independent quorums and current membership gates. Verified backup/restore CLI and HTTP restart/recovery acceptance added. | Real local HTTP sessions exercise author plus two reviewers, self-approval denial, shared history, restart, restore, revocation and audit verification. Host durability still requires persistent storage and a host-level restore test. Authentication is required for attributable approvals. |
| **3. Cost and latency realism** | Interactive cache/batch/retry/QPS/concurrency controls with visible summary; token/ownership/tier assumptions and volume sensitivity; measured profiles with P50/P95 and scoped confidence bands; explicit queue model when assumptions are accepted. | Deterministic arithmetic, applicable-rate, empirical-profile, load-scope and chart tests. Costs omitted by the user remain excluded; a modeled queue is not a measured SLA. |
| **4. Validation loop** | Recommendation or exact shortlist → selected golden-set revision → Dataset/Validate/Review workflow; supplied-answer guest path and live preflight; intervals, paired comparisons, human/multi-judge agreement and explicit evidence application. | Root/lab DOM fixtures and backend grading/statistics tests preserve IDs, dataset hash, failed/missing cases and measurement dates. No inference starts just by staging. Actual model calls require available endpoints, configured credentials and quota. |
| **5. Operations** | Immutable captured series baselines; drift/spend rules with stale-data states; persistent catalog watch/retry state; backoff and automatic pause after repeated failures; atomic scoped telemetry receipts/conflicts; OTLP JSON ingestion; corrected alert metrics; policy adapter. | Transaction rollback, cross-scope access, duplicate conflict, source sanitization, recovery, restart and approved-policy/consumer/telemetry/revocation fixtures. Background work needs an awake enabled process; alerts are in-app/pull metrics, not unconfigured emails. |
| **6. Scale and lifecycle** | Paginated catalog/candidates, native module worker with stale-result cancellation, explicit bounded optimizer, observation hashes/versions/pins/deprecation and freshness enforcement. Fresh performance report includes 466/1,000/5,000 synthetic candidates. | CPU measurements and source hashes are retained. Real worker/input timing is a separate Chromium CI gate. No constant-time or device-independent 100-ms guarantee is stated; heavy analysis exceeds that duration. |
| **7. UX and accessibility** | Three evaluation steps, visible task actions, clearer partial-evidence next actions, explicit run blockers, wrapped narrow-screen controls, chart previous/next and Page Up/Down selection, live announcements and reduced motion. | Actual-module DOM and structural tests pass when listed in VERIFICATION. Prior V14 CI exposed 477px lab overflow at 390px; targeted sizing/wrapping changes and diagnostic screenshots are supplied. V15 native/mobile/rendered contrast and assistive-technology acceptance remain distinct checks. |
| **8. Advanced decisions** | Direct A/B scenario entry, editable named quality gates, weight sensitivity/ablation, bounded two-class traffic allocations and one explicit fallback, immutable policy export and consuming runtime, continuous observed baseline comparisons. | Existing algorithm tests plus new visible-path and integration regressions. Optimizer is exact over its declared pair/grid search only. Routing quality must be measured; publishing a policy does not wire an external service automatically. |

## Practical acceptance path

1. Open an empty guest workspace. Inspect a real public result, its original source and configuration, then find an exact current catalog match. Do not silently fill missing latency.
2. Change cache/batch/retry/QPS/concurrency and confirm the assumptions summary and eligibility change together. Inspect a missing-rate blocker instead of receiving an invented discount.
3. Select a small saved set and stage two fixed models. Review supplied outputs locally; verify incomplete models cannot publish complete evidence. Separately run inference only with your intended key/quota.
4. Capture the evidence in a decision; export/import and verify it. In a team, require the configured independent approvals; an author cannot supply those votes.
5. Capture a monitoring baseline from real same-series observations. Send a changed event with an existing ID and confirm 409/atomic rollback; send a new observation and inspect alert/recovery and its receipt.
6. Restore private storage to a new directory and re-open the original accounts/records. Confirm the actual hosting disk survives restart and redeployment.
7. Run the native browser CI gates and inspect dark/light/mobile screenshots before accepting this release on your host.

## Boundaries not replaced by code

No public source covers every current endpoint with task-specific confidence. The catalog is upstream metadata, not independent identity verification. Historical coding benchmarks cannot become customer-support accuracy merely by relabeling their axis.

SQLite triggers and linked hashes provide append-only application behavior and tamper evidence; an administrator with full database control can rebuild them. Independent retained checkpoints/backups and organizational custody remain necessary. Multiple accounts are not proof that different people control them.

The included adapter provides concrete OpenTelemetry JSON ingestion, telemetry/Prometheus exports and approved-policy consumption. It does not automatically configure a customer's internal feature-flag, compliance, observability or provider system. External transport and endpoint credentials belong to that integration.

This release is a functional, tested beta. Native V15 rendering, the chosen production host, live endpoint availability and independent security/accessibility review must be established separately. No production certification is claimed.

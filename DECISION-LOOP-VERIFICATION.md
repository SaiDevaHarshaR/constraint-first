# V15.3 verification

Base: V15.2 platform full source. API remains 15.0, engine snapshot versions preserved (12 through 16 supported as before). No production deployment, live model calls or hosted data changes.

- JavaScript: 156 passing tests, including 5 new tests on exact public cohort mapping, incompatible/ambiguous evidence, preservation of measured scores, conditional uncertainty, tariff validation, full ZIP extraction and actual offline replay. Tampering with an archived file causes the verifier to reject it.
- Backend: 175 passing tests plus 8 passing subtests, in temporary storage. Existing permission, storage, monitoring, billing, OIDC, quota and operational regression coverage. No live identity provider, payment processor or external telemetry receiver tested.
- Native Chromium: actual V15.3 modules and real native worker with mocked HTTP responses. New inline cohort import using published records and explicitly fictional fixture prices; actual weight scrubbing, compare and validation handoffs; previous constraints, diagnostics, golden-set, immutable decision, theme and five-view mobile-overflow checks. No live deployed browser/provider claim.
- New DOM fixture: exact catalog associations and atomic attach, unknown timing stays missing, real cards take precedence, live method/weights, shortlist compare, validation and monitoring handoffs. Existing UI fixture suites checked as well.
- Static: 216 unique HTML IDs; labels, ARIA references, assets/imports, JavaScript syntax, responsive declarations.

## Acceptance mapping

| Requested area | What changed | Still requires real-world evidence/configuration |
|---|---|---|
| Public evidence | Third source, comparable cohorts and direct exact-ID attach, per-record provenance, count and coverage | Most current endpoints still need validated quality and timing; historic publisher data is not endpoint verification |
| Uncertainty | Visible supplied intervals in chart/tooltips, conditional ranking interval panel and memo; original metric displayed | No inferred bounds; cost range and joint correlations need suitable observations; use existing paired-block diagnostic for joint uncertainty |
| Ranking | Direct scoring-method/weights beside chart, existing Monte Carlo weight scenarios and regret controls linked | Weight scenarios are not production success probabilities; Pareto frontier correctly independent of weights |
| First run and workflow | Inline non-modal matching; real-first on fresh workspace; connected compare, Playground, validation, measurement, decisions and monitoring | Actual eligible real-model shortlist depends on exact catalog matches and quality/timing evidence |
| Guest | Direct local workflow and optional bounded free trial, explicit host requirement | Hosted trial needs configured key and live free endpoint; repeated measurements and team review need authentication |
| Pricing/plugins | Form-based tariff builder, observed-rate starter, provider references, file input for signed plugins | Real monthly thresholds and regional/contract rates need reviewed source; executable plugins not added |
| Audit export | Reproduction ZIP with frozen model cards, inputs, score components, applicable intervals, matched bundled records, source hashes and Node verifier | Source truth and independent authenticated approvals remain separate |
| Operations | Direct monitoring navigation; preserve tested existing routing/drift, scheduler/outbox, and integrations | Actual routing consumer, persistent storage, scheduler activation, external alert delivery, HA/load/security testing and enterprise SLA not established |

No claim of full enterprise production readiness. No invented evidence, new mandatory paid dependencies, deployment or provider charges.

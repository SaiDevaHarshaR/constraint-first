# V15: attributable evidence and connected operations

12 December 2026. Manual source update; nothing is deployed by this package.

## Changes you can see

- **Select → Published benchmarks:** a searchable library of 69 actual Aider polyglot run configurations. Each entry retains its original checkpoint/configuration, source, run date, counts, method, and interval where supported. Exact reviewed catalog mappings lead to current price discovery; no similar-name score substitution. Attach a coding result explicitly, then validate it on your own set or measure that endpoint.
- **Select → Workload assumptions:** cache, batch, retries, peak requests and concurrency remain interactive, with a live summary. Scenario comparison, portfolio search and additional quality requirements now have visible entry actions.
- **Evaluations:** three keyboard-accessible steps—Dataset, Validate, Review—replace the continuous stack. The validation handoff names the chosen saved set, version and exact models. It distinguishes guest supplied-answer review from authenticated live execution and shows blockers before a run.
- **Chart:** measured response confidence bands appear only for the selected, applicable measurement profile. Previous/next controls and Page Up/Page Down can select overlapping points, including in 3D. Confidence intervals are not individual-response prediction ranges or provider SLAs.
- **Monitoring:** capture an immutable reference window from an authorized metric series; use it for subsequent quality/latency/cost drift rules. Missing/stale series remain visible. Catalog baselines and failed-job retry state survive process restart. Repeated failures back off and pause after five attempts.
- **Integrations:** transactional observation batches, content-conflict detection for reused event IDs, auditable receipts, and a bounded OTLP/HTTP JSON trace adapter. Prompt/answer attributes are discarded. Recovered alerts no longer remain counted as open in exported metrics.
- **Recovery:** verified SQLite backup manifests and restore into a new directory. An actual HTTP acceptance script exercises accounts, team records, independent approvals, restart, restore and member revocation.

## Public evidence boundaries

The bundled [Aider source](https://aider.chat/docs/leaderboards/) has **69 configurations**, **33 mapped runs across 26 exact catalog IDs**, and **63 consistent full-suite rows** with a locally computed conditional Wilson interval. The remaining six rows do not receive an invented interval. One model can have several configurations; these counts do not mean 69 independent models or replications.

The snapshot is pinned to source commit `cb6a152e5ee27fbc77ac499d5e628ccd74a5fa2a`; its raw SHA-256 is `85a50b25953512d18ba4bb0c23c0b8e626fcf9a5b52d287644b8a0b44b9535de`. Both are preserved in `data/aider-evidence.json`. The included raw YAML and Apache license let you reproduce normalization. Run dates remain historical after refresh. These are model-plus-tool coding results, not measurements of your application or current provider route.

Live catalog retrieval during development returned 466 listings, with 15 of the mapped IDs present at that observation. Availability is not a fixed promise. Two fetched GPT-4.1 provider routes reported no performance values; those remain unknown. Fictional examples retain fictional provenance.

## What has not happened

No production deployment, provider inference, paid request, external message or customer-data migration was performed. Authenticated identity remains required for attributable shared approvals. Durable storage and an awake worker must be configured on the host. Real workload observations must be collected or imported.

See `VERIFICATION.md` for actual tests, including the separate V14 native-browser baseline and V15 checks still requiring a functioning Chromium installation. Passing code tests does not certify organizational security, accessibility, uptime or provider behavior.

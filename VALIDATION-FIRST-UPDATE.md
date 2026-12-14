# Constraint First V15.5 — Validation first

Base: V15.4 evidence discovery. API remains 15.0-compatible. New build revision: `15.5-validation-first`.

## Five changes

1. **Actionable eligibility.** Published-metric candidates awaiting endpoint/workload verification are separated from known hard-limit failures and reported metric gaps. The Select recommendation area shows a validation shortlist rather than an eligible winner when evidence is insufficient. Golden-set validation and timing preparation are direct actions. Unknown latency, cost, or required evidence never passes a hard gate; the fully eligible count can legitimately remain zero.
2. **Visible uncertainty.** The main tradeoff chart draws supplied quality intervals with high-visibility whiskers, original lower/upper values, interval method, confidence level and sample count, including for an unqualified historical candidate when its metric is comparable. Tooltip ranges are conditional on other inputs being fixed. The provisional discovery score is separate from production ranking. Measured latency intervals still require a matching workload. Missing confidence intervals stay unknown; no Wilson interval is inferred from an aggregate index without case counts.
3. **Zero-click discovery.** A fresh untouched workspace attempts automatic exact-association import of up to six candidates, using an observed catalog plus bundled evidence, then the optional public feed. It chooses one named comparable cohort, preferring available intervals where sufficient matches exist; this is not a choice based on the highest score. Hard limits are not relaxed. No inference runs automatically. Existing, edited, locked, opted-in fictional or intentionally emptied workspaces are not automatically replaced. With no safe current catalog association, a historical preview is shown instead of invented current models.
4. **Compact library.** The full association list starts collapsed, supports search and filters, and shows eight rows per page. The manual configuration search is also paginated (six rows) and scroll-bounded. All associations remain discoverable.
5. **Identity clarity.** Compare offers an Evidence matches filter; matched cards show the published checkpoint identity and retain the exact catalog identifier and upstream name. Ambiguous associations and listings without a published association are labeled. A listing is not an endorsement or a verified endpoint; names are not silently rewritten or discarded simply for looking unfamiliar.

## Install manually

1. Back up your V15.4 folder and private data. Preserve `.env`, databases, storage settings and any encryption secrets.
2. Extract the update ZIP and copy everything inside `replacement-files` into the existing project root (the folder containing `run.py`). Merge/replace matching paths. No deletions are required. The full ZIP is an alternative for a clean installation.
3. Run `npm test`, `npm run test:ui`, and your backend regression suite. Start with `python run.py` using your existing environment.
4. Push your changes manually to your connected repository if you want Render to deploy them. Hard-refresh and check `/health` for `build_revision: 15.5-validation-first` (API version 15.0), and the V15.5 footer. For a true first-visit test, use a new guest browser profile, not your existing saved workspace.

The existing optional benchmark feed still requires the host configuration described in EVIDENCE-DISCOVERY-UPDATE.md. Actual live catalog coverage and current endpoint quality/latency have not been measured in this release. Do not loosen hard gates to force a green eligibility number. See VALIDATION-FIRST-VERIFICATION.md for test boundaries. No cloud deployment was performed.

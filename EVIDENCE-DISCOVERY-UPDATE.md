# V15.4 — Evidence discovery

Base: V15.3. API compatibility stays 15.0. Health build_revision: 15.4-evidence-discovery.

## What changes in the application

- A fresh Select workspace opens an inline real-model evidence preview automatically. No sample model is inserted. Discovery retrieves the observed catalog and bundled evidence in parallel with the host's benchmark metadata request. This is not a model inference call.
- The bundled Aider, LiveBench and publisher comparison tables contain 313 records associated with 47 distinct reviewed endpoint IDs (12 LiveBench associations, expanded from 4). This is a union of historical mapping IDs, not the number currently present in the live catalog or the number of workload-verified endpoints.
- `GET /evidence/library` adds the documented OpenRouter benchmark feed for Artificial Analysis, retaining native intelligence, coding and agentic index values, upstream snapshot date, retrieval date, original model identifier, source URL, record hash and snapshot hash. The feed lacks sufficient evidence of the actual endpoint, settings, run date, n, CI and evaluation protocol; these remain unknown. The application neither treats a composite index as a task pass rate nor invents latency. Feed and analyst-reviewed associations are discovery-only. Exact provider-supplied canonical_slug matching is allowed for the feed; aliases, routers and fuzzy name matches are not automatically matched.
- The evidence panel reports distinct observed listings, historical matches, feed matches, unambiguous and missing matches. The first-run preview lists up to six candidates for validation using a separate two-metric fixed utility (known cost and original named metric), explicitly not an eligible production recommendation. Known limit failures are shown. Neither latency nor compatibility is assumed.
- Choose a comparable cohort, or attach a published configuration directly from its row with Attach & re-rank. Multiple candidate configurations require an explicit selection. Existing measurements are not silently replaced; changing the chosen scale or replacing an existing measured score in a single-row operation requires confirmation. Manual associations require a real catalog ID and explicit acknowledgement and stay discovery-only. Hard limits are not changed by attachment.
- New attached public evidence requires a named dimension, common scale, dataset revision and protocol; switching to legacy linear scoring cannot bypass these constraints. Missing or unverified inputs cannot satisfy hard limits. Existing frozen snapshots retain their original behavior when new fields are absent. Named metric, unit, scale, supplied confidence interval and conditional weighted-score interval are visible where applicable. Named-scale chart intervals require a valid sample count, level and method. The Markdown memo and reproduction archive preserve original metric and evidence fields. Raw historical source records are included where their shipped hashes match; a dynamic feed claim is preserved in the frozen card, but the original upstream feed record is not guaranteed to be available in the archive.
- Live weight sliders and fixed utility, weighted product and fixed-ideal distance scoring remain visible beside the chart. The direct 128-weight-scenario action uses the existing science diagnostic for pools over 300 models. Sensitivity scenarios are deterministic and not probabilities of real production success. Weight changes alter rank, not mathematical Pareto dominance at fixed data and constraints.

## Apply the replacement ZIP

Back up the project and preserve `.env`, private storage and encryption secrets. Extract the update, copy the contents of `replacement-files` into the V15.3 project root, and merge/replace matching paths. No files need deletion. Review the file list and run `npm test`, the backend suite, and browser checks before pushing to your own GitHub repository. No deployment was performed.

The provider feed uses the existing host `OPENROUTER_API_KEY` (never a user's private key); set `PUBLIC_BENCHMARK_FEED_ENABLED=1` to enable (default), or 0 to disable. No key means bundled evidence only. The feed is refreshed on demand with a six-hour cache, bounded response size, timeout and a five-minute failure cooldown. A failed refresh retains a dated previous successful snapshot. This does not bypass data-residency policy. The host must be able to reach the provider API. No provider key or network access was available to validate the live feed here.

Official references:
- https://openrouter.ai/docs/api/api-reference/benchmarks/get-benchmarks
- https://openrouter.ai/api/v1/benchmarks
- https://artificialanalysis.ai/methodology/intelligence-benchmarking
- https://github.com/LiveBench/livebench.github.io/blob/main/public/table_2026_06_25.csv (bundled table verified against Git blob 17c5d65a7e8a4a3994466becc571026d582caa18)

After deploying, hard-refresh and verify the footer V15.4 and `/health` build_revision `15.4-evidence-discovery`. Open a clean guest session, inspect the source status and observed denominators, attach an individual row, and check that the candidate displays the original metric and missing verification requirements. Do not mistake a historical or permaslug association for current latency/quality verification. Render free storage remains ephemeral.

## Acceptance boundary

The mapping/attachment and presentation workflow is implemented and tested with local fixtures. Comprehensive current endpoint quality and timing, actual matched coverage of the hosted catalog, public feed response with the real host key, and live provider behavior are not verified. The historical evidence library cannot legitimately establish those results. No external inference, paid calls, credentials, or cloud changes were made.

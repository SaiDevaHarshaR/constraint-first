# Constraint First 15.1 — decision science

## Install (manual; no remote deployment)

Back up the existing source, `.env`, encryption secret and data. Use the full ZIP if unsure of the current source. The replacement ZIP is a union of changes against V15 and its evidence-readiness patch; extract `replacement-files/` into your project root. Do not overwrite private configuration, database files or mounted storage. Verify `PATCH-MANIFEST.json` for the two accepted baseline variants. Test on a separate copy first.

```powershell
npm test
npm run test:ui
python tests/qa_static.py
python -m pip install -r backend/requirements.txt
python run.py
```

Run backend tests from `backend/` using `python -m unittest discover -p 'test_*.py'`. CI also runs the browser scripts; native Chrome/Chromium may be selected with `CHROMIUM_PATH`. Open http://127.0.0.1:8000/ and hard-refresh. Footer must say V15.1; health returns API version `15.0` and `build_revision: 15.1-science` (API-compatible). No new runtime dependency is needed. The `render.yaml` free plan is unchanged. `render-persistent.yaml` is optional and paid: follow the backup/migration guide before use. Its opt-in preflight rejects temporary storage, but does not prove durability.

## First decision

1. Select → **Start with public benchmarks** → select LiveBench or Aider. LiveBench shows 28 historical configurations and 196 derived dimension records. Choose a dimension and **Import reviewed [dimension] cohort**. Confirm the limitations: only four reviewed name associations, not exact verified provider configurations. A current catalog listing must match exactly. No timing, case count, interval or price is invented. Other historical records are inspectable but unmapped.
2. **Decision method & robustness**: fresh workspaces start in the versioned comparable-protocol research mode. Existing saved workspaces retain their method. The fictional example-only workspace uses the original arithmetic. Choose a single common scale; missing/conflicting dataset identities or grading protocols block research ranking. Require complete source, date, applicable timing and statistical evidence via the separate **Evidence requirements** policy before an operational decision. Explore mode is illustrative.
3. Edit budget/quality/latency and existing visible workload controls (cache read/write, batch, retries, peak QPS/concurrency, output distribution, region/FX profiles and ownership costs). Select a workload-matched P95 profile or declared mean queue model. Unknown rates and incompatible measurements must not be treated as zero. Do not assign a provider's whole-response throughput to decode throughput.
4. Validate a fixed shortlist on an explicit golden-set revision. Guest mode supports importing and grading answers; live runs require a configured key, account or explicitly enabled bounded guest trial. Statistics show bootstrap, exact paired tests, Holm correction, reviewer agreement, paired sample-size planning and normalized duplicate/known training-prompt overlap. Review real measurements and apply only the appropriate scale and scope.
5. Alternatively **Import your own measured quality** with a case-level CSV. Supply the versioned population/scale, HTTPS provenance URL, actual measurement date, run ID and grading protocol. To use Bayesian mode, attest disjoint independent cases from the same fixed model/population/protocol. Each new run appends hashed case IDs and a source hash. Duplicate run IDs/file hashes/case hashes are rejected. Prior Beta(1,1); posterior mean and 95% credible interval are stored on a distinct scale. Raw IDs and CSV are not uploaded by the importer; source claims and hashes may be included in saved decisions. Hashes are not guaranteed anonymous. Different protocols/models must use a separate series. A model's training leakage cannot be inferred from these checks.
6. In **Decision method & robustness**, choose fixed-reference utility, weighted product, or fixed-ideal distance. Set reference values and exponent independently of limits. Stress-test 128–1,024 seeded weight scenarios in a worker; inspect finite worst regret, win share and quality break-even. Export a hash-verified decision plus settings and results. This is weight uncertainty only, not a calibrated joint metric distribution.
7. Freeze a decision, use the existing team review workflow, set up independent approvals and service ownership, then enable monitoring only on an appropriately configured host. Attach real telemetry to test quality/cost/latency drift. Existing V14/15 governance, scenarios, portfolio, monitoring and integrations remain in place. They are not certified enterprise operations.

## Research artifacts

`engine/decision-science.js`, `engine/statistical-design.js`, `scripts/build_livebench.py`, `data/livebench-2026-06-25.csv`, `data/livebench-categories.json`, and `data/livebench-evidence.json` provide inspectable, versioned calculations. Run `python scripts/build_livebench.py` to reproduce the bundle. Published score data: LiveBench, https://livebench.ai/, CC BY 4.0; pinned source files are verified against Git blob IDs. The derived category means are not the official aggregate leaderboard. The dataset SHA is unknown; the scores snapshot and category-file hashes refer to published files, not individual cases. Artificial Analysis data is not redistributed; other sources need terms and metric/protocol verification. See `methodology.html#decision-science` and `METHODOLOGY.md`.

No paid inference, external alerts, GitHub push, or cloud deployment was performed. This is a research-beta software update, not production acceptance.

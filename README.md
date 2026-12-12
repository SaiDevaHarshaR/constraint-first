# Constraint First V11.7 — Evidence-first research beta

## Upgrade from V11.6

Merge the release files into your existing repository, preserving `backend/.env`, your configured private storage directory and all existing databases. Stop the previous service, run `python run.py`, then verify `/health` returns version `11.7`. On Render, push the reviewed commit to the existing connected branch; keep `ACCOUNT_MODE=multi`. No additional service or database migration is required. Do not commit secrets, private datasets or databases. The free Render filesystem is not durable; use synthetic demo data there and export anything important.

## Research workflow

1. **Fresh workspace:** no fictional models are loaded. A public catalog request starts in the background, with a visible Browse real models action. Import individual listings through Compare, or use Import matching listings (up to 300 workspace models). Existing modified demos are preserved; original legacy demo seeds are no longer silently restored. When real models exist, demos are excluded from the decision engine. Load example models is explicitly opt-in. Import model cards accepts a JSON array or `{models:[...]}` in the normalized exported schema and treats them as unverified user estimates.
2. **Evidence:** select a model and edit its price, first-token time, throughput, quality, context and licensing status. Quality includes the type, scale identifier (dataset + version + scoring metric), source, methodology, date, sample count, and optional interval with stated method. A score is not a task success probability. Multiple scored real models with incompatible or unspecified scales are not ranked together unless a scale is selected. An exact-match golden set may yield a 95% Wilson interval under binomial assumptions; mixed/judge grades do not get a fabricated interval. Benchmark evidence must refer to a fixed effective model. Latency is a static per-response estimate and observed provider throughput, if available; no peak-load SLA is inferred. Local score-change history is bounded to 150 changes and accompanies JSON exports.
3. **Pricing:** public prices are sourced from https://openrouter.ai/api/v1/models, converted from USD/token to USD/million tokens. The snapshot observation time is displayed. Cache-read/write and request fees are carried when supplied; batch rates remain unknown until supplied by the user. Region, data residency, fine-tuning and rate-limit fields are explicitly unverified. Refresh uses the backend's five-minute cache (stale fallback is labeled). Existing price-change history records input/output changes only on observed refreshes. Manual price overrides are retained rather than silently overwritten.
4. **Cost assumptions:** baseline is 100% realtime, no caching/batch/retries. Input and output totals plus optional per-request input overhead are multiplied by 1 + retry percentage. Realtime input is divided into full-price, cached-read and cached-write shares; batch input/output use separate supplied prices. Request fees and user-entered extra fees are applied per attempt. Missing rates for a used tier make the estimate unknown. Unknown request fees are treated as zero unless supplied; not a quote. Excludes taxes, special pricing tiers, provider-specific tool fees beyond entered overhead, queueing and infrastructure. Peak QPS and concurrent users are planning inputs; approximate in-flight request counts use service-time estimates, not measured capacity. The sensitivity panel plots costs at different volumes (including -20% and +20%).
5. **Decision:** hard filters apply before weighted ranking. Candidate filters, sort, optional columns and 25-row pagination reduce clutter. Pin a shortlist, save up to 12 local scenarios and compare their recommendations on current evidence, export CSV/JSON/Markdown decision memos. A locked share link includes only workload/constraints/weights in the URL fragment, not prompts, datasets, model evidence, credentials or a historical result. Evidence must be imported independently; unlock to edit. JSON captures evidence and results for reproducibility. The existing print/PDF path is retained.
6. **Evaluation:** guests may browse free-listed endpoints, compose prompts and export dataset JSON/JSONL; hosted inference and private saves require sign-in. Example prompts and rough generation-cost estimates precede execution. Availability and final cost are not guaranteed by a listing; judge/tool/retry costs are excluded from the estimate. Live requests and evaluated references go to OpenRouter and upstream providers. Do not use secrets, personal data or confidential material. Generic evaluation JSONL uses `input`, `expected_output`, and `grading`; adapt it to your harness. Manual human scores may be supplied, but multi-rater annotation and agreement are not implemented.
7. **UI:** first-visit help can be dismissed persistently; tour is in Help. Existing non-modal spotlight, keyboard-operable 3D projection with axis labels, both themes and mobile stacking remain. No runtime dependencies added. CI now runs the current offline Chromium regression instead of the older simulated DOM fixtures.

## Verification and release limits

- 21 JavaScript tests and 50 Python tests passed; synthetic 300-candidate engine timing was about 20 ms in one local run, not a browser/rendering or hosted performance guarantee.
- Offline Chromium checks exercise actual HTML/CSS/application JavaScript with mocked storage/API: empty startup, explicit examples, live recalculation, missing rates, table filters, volume sensitivity, scenario comparison, catalog import, evidence editor and scale filtering, guest/privacy notices, and mobile width. Structural HTML/ARIA/asset checks also passed.
- Live API availability, hosted HTTPS behavior, independent security testing, full accessibility/contrast audit and production persistence still need verification. Actual third-party evaluation harness integrations, multi-user team sharing, provider-specific regional/rate-limit metadata, human inter-rater agreement, historical benchmark sweeps and commercial billing are not complete. No real inference calls, payments or deployment performed.

### Current test commands

```powershell
npm test
python tests/qa_static.py
cd backend
python -m unittest discover -p 'test_*.py'
cd ..
python -m pip install playwright
python -m playwright install chromium
python tests/browser_v117_offline.py
```

The sections below are retained for historical context and base installation instructions; version-specific historical instructions and test counts do not describe the current release.

---

Constraint-first AI model selection, Pareto analysis, comparison, streaming playground, LLM judging, golden datasets, benchmark summaries, requirement extraction, routing experiments, and decision exports. V11 retains the V9 light/dark workspace and adds invite-based accounts, persistent private workspaces, account-scoped datasets and benchmark history, quota enforcement, source-linked evidence, backups and optional sandbox billing.

**Release boundary:** suitable for local testing and a small invited beta after deployment smoke checks. Not a production-certified public SaaS. No hosted instance, real provider inference, real payment or independent penetration test was verified. Offline Chromium rendering and UI interaction checks use the actual frontend HTML, CSS and application code with mocked storage and API data. Navigation to the local HTTP server was blocked by the execution environment. The tests use mocked upstream responses.

## 1. Local setup (Windows)

Extract into a **new folder**. Do not overwrite your working V10 install or copy its database into a public static directory. Use PowerShell from this folder:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
.\.venv\Scripts\python.exe run.py
```

Open `http://127.0.0.1:8000/` directly. Stop the old frontend and backend processes first, particularly anything using port 8000. FastAPI serves every UI file and API on one origin. Do **not** run the old `serve_frontend.py` or expose the project root with a general-purpose static server. The default local mode allows calculator use without an account and without an inference key. Add an eligible, configured OpenRouter key to `backend/.env` privately only when ready to test inference; never commit it. Keep provider-specific data sharing and free-tier limits in mind; use synthetic prompts only.

## V11.6: finish the UX polish

- Applying the 50k-message workload collapses the example card into a compact **Example applied** state. Show example expands the original example; subsequent workload/constraint edits change the label honestly. The applied state persists in saved workspaces. The workload details keep their current expanded/collapsed state.
- Rejected rows show the actual gaps inline, in their accessible row label and in a native hover tooltip. Chart tooltips put the same computed gaps above the numeric readings, with a native SVG title fallback. Unknown evidence stays unknown.
- Quality, cost and latency weight bars now live **outside** the collapsible Adjust weights section. The table header explicitly reads Weighted score / 100 and explains the score on hover. Rejected rows are not ranked.
- Show me around uses a regular click-through overlay instead of any HTML dialog. Only the guide card intercepts pointer events. The highlighted inputs are usable while the guide is open. Skip and Escape still dismiss it; Help replays it.
- Replace demos with real models opens a guided catalog import. No models are deleted on navigation; explicitly remove demos once a non-demo model is in the workspace. Imported/custom models and existing comparison selections are preserved until removal is confirmed. New listings still require real quality and latency evidence.
- Fixed overlapping currency prefix in the budget input. Both themes, guest/account security, API routes, storage and the existing Render blueprint remain unchanged.

**Verification:** 14 JavaScript unit tests, 49 Python backend tests, all three simulated-DOM suites, and HTML/asset checks passed. Offline Chromium exercised the actual application UI with mocked storage and catalog: budget 100→40, visible row/point rejection details, three collapsed weight bars, interactive tour, example collapse/expansion, real-model replacement, light mode and mobile width. HTTP navigation and live provider calls remain unverified. No deployment was performed. Run `python tests/browser_v116_offline.py` with Playwright and Chromium installed for the offline checks.

**Upgrade:** merge V11.6 into the existing repository, preserving `.env`, databases and Render environment settings. Push to the connected branch and verify `/health` reports `11.6`. Asset URLs are cache-busted; hard refresh after deploying.

## V11.5: guided exploration and ranking clarity (historical)

- The example card is visible above the constraint controls. Click Use this example, the welcome hint's Use example, or the labeled Workload preset > Support · 50k messages. All three populate the same illustrative 15M input / 5M output workload. Existing inputs are never overwritten just by opening the tour.
- Show me around now opens a **non-modal** spotlight walkthrough (`dialog.show()`), with a clickable page and a small guide card. The first step offers the support workload; Next preserves current inputs. Skip or Escape dismisses the guide, and Help replays it.
- A single qualifying model now gets a specific, optional suggestion based on complete candidate evidence. With $40 and the default demo workload, Nova is the only fit; increasing the budget to $45 would also qualify Atlas. Nothing is changed automatically. If no evidence-backed adjustment is available, add missing evidence or browse additional models.
- Playground automatically requests the free-model listings on first entry, without calling inference. Shared in-flight requests avoid duplicate catalog fetching. Loading, retry and unavailable states are visible; failed requests do not trigger an automatic retry loop. Existing guest and free-only inference restrictions remain.
- The three normalized ranking weights are always visible in the ranking section header, even if its details are collapsed. The candidate table and comparison table show weighted fit / 100 for qualified models only (rejected and incomplete rows are not ranked). Chart hover and keyboard focus display each actual violated constraint and missing evidence, including constraints not shown on the chart's axes.
- No new dependencies or database migration. Both themes and the existing guest/account and deployment configuration are retained.

**Verification:** 14/14 Node unit tests, 49/49 Python tests, all three simulated-DOM suites and structural asset checks passed. New regressions cover exact single-fit advice, unchanged hard limits, score display, normalized weight summary, the non-modal guide and explicit example application, automatic catalog discovery with loading/failure/retry and deduplication, and exact chart violations. Chromium launched but navigation to the local HTTP server was blocked by administrator policy; real rendered layout and live provider availability still need verification. No paid inference or deployment was performed.

**Upgrade:** merge V11.5 into your existing repository. Keep your `.env`, existing database files, private storage path and Render environment. Push to the connected branch, restart/deploy, and check `/health` for `11.5`. Asset URLs are cache-busted.

## V11.4: feedback and core-loop reliability

- Every valid input edit recalculates synchronously. The SVG chart redraws on the next animation frame from the same result snapshot; identical blur/change events are ignored. With the original fictional catalog and default workload, reducing the budget from $100 to $40 changes the top fit from Atlas ($45) to Nova ($28) without Enter or blur. Invalid inputs clear results and plotted limits rather than displaying stale recommendations.
- Selecting a point or table row shows that candidate's metrics and status prominently. A distinct top-ranked summary remains visible. Editing requirements returns to the top-ranked fit. The row and inspector receive a short visual highlight; reduced-motion settings are respected.
- With no qualifying models, explicit possible constraint changes are generated only for candidates with complete required evidence. Options are ordered by fewest limits changed, then cost. Nothing changes until the user applies an option. Quality and budget/latency targets are conservatively rounded to the input step.
- What should I enter? now contains a one-click illustrative 50,000-message support workload (300 input and 100 output tokens per request: 15M input and 5M output monthly). The first-visit guide is opt-in; Help still replays the spotlight walkthrough.
- Comparison and Playground empty states provide useful actions; the latter retains guest access restrictions for live calls. The ranking controls open by default and use relative weight sliders normalized to 100%. Custom values persist in local or saved account workspaces; all-zero weights are invalid. Demo metric edits display a Modified demo tag based on comparison with the original fictional catalog.
- Secondary actions are quieter; small screens use a visible constraint drawer summary and stacked results. Dark and light designs, existing API routes, SQLite files, environment variables and guest/account behavior are retained.

**Upgrade:** merge this package into the existing repository, preserving `backend/.env`, database files, private storage and the Render environment. Do not create a second service. Restart locally with `python run.py`; for Render push the changed files to the connected branch and verify `/health` reports `11.4`. Cache-busted frontend asset links are included. Keep secrets and local DB files out of Git.

**Verification:** 14 Node unit tests, 49 Python backend tests, structural checks and three simulated-DOM suites passed, including the actual SVG renderer and budget regression. The real Chromium test `tests/browser_polish.py` is provided; install Playwright and Chromium locally and set `CHROMIUM_PATH` to your browser executable before running it. Browser launch succeeded here but HTTP navigation was blocked by an administrator policy, so visual rendering and live browser interaction remain unverified. No live LLM calls or hosted deployments were performed.

## V11.3: First-visit guide and real-model discovery

- First visit displays a small, dismissible welcome hint; the optional 11-step spotlight tour opens only when requested. Next and Back move through the actual UI. Try this now leaves the tour and opens or focuses the selected control. Skip or Escape dismisses the guide. The browser remembers dismissal; Help lets users replay it at any time. No tour analytics or paid model calls.
- A persistent explanation and Demo labels identify fictional Atlas, Nova, Arc and Sage values in the workspace. Demo recommendations are explicitly marked, and the demo recommendation opens real model discovery rather than attempting inference.
- Remove demo models deletes only fictional entries and their comparison selections. Restore demo models adds missing defaults without replacing custom/real models. Editing a demo does not certify it as real evidence.
- Browse real models opens Compare and requests the public catalog. Provider listings may have unknown quality, generation speed or open-weights status; fill missing fields with comparable evidence, not invented scores. Select Add model to enter your own model or benchmark values.
- Help explains all four views, chart semantics, storage, account restrictions and estimated-vs-measured quality. Contextual expandable tips appear in the constraints and model editor. The guest policy, account protections and API quotas remain unchanged.

### Update an existing Render Blueprint

The default `render.yaml` already contains `ACCOUNT_MODE: multi` as an environment-variable entry. Open the deployed web service in the Render Dashboard, choose Environment, and set the key `ACCOUNT_MODE` to the value `multi`. Save and deploy. Keep the matching YAML entry in your existing Blueprint; do not replace your full service definition or create a second service just to change the value. Push the V11.6 code update to your existing GitHub branch and let auto-deploy run (or choose Manual Deploy > Deploy latest commit). Test `/health` on the actual deployed URL in a private browsing window: expect version `11.5`, `account_mode: multi`, `guest: true`. Then open `/guest`. If the old browser login dialog still appears, check that the latest commit is deployed and the running service has the intended environment variable. See https://render.com/docs/configure-environment-variables . Do not put API keys, invite tokens, local DB files or `.env` in Git. Keep the existing private storage path unchanged.

Use the free Blueprint only as a disposable demo. Accounts, datasets and other SQLite data under `/tmp` may disappear after a restart or redeploy. Real users need durable storage, backups and recovery tests before launch.

## V11.2: Optional sign-in and troubleshooting

In multi-account mode, `/` now opens the calculator directly. The header has a visible **Sign in** link; `/signin` has **Continue as guest**. Guests can use the calculator, charts, public catalog, comparison, local decision shortlist, routing simulation and local exports. Draft scenarios are stored on the current browser only. Live inference, AI briefs, private datasets, server saves, benchmark history and account billing remain authenticated and invite-only. Guest requests to protected APIs are rejected by the server. No shared guest database or inference quota is created. Sign-in does not automatically migrate a guest scenario into a private account; export the guest scenario first if needed. Local non-account mode and separately configured Basic Auth mode are unchanged. This upgrade does not deploy a cloud server.

V11.2 adds an explicit `/guest` link above the login form, a no-cache redirect, versioned guest assets and a startup banner reporting the active account mode and SQLite folder. Use `ACCOUNT_MODE=multi` in `backend/.env` (or in the hosting environment) for guest access and optional accounts; the old private password mode remains intentionally protected. Existing SQLite paths are not changed. Stop old servers, launch `python run.py` from the updated project, and open `http://127.0.0.1:8000/guest`. The current guest health response reports version `11.6`. If changing install folders, keep the original private storage path or migrate the database files with the server stopped.

## 2. Try isolated accounts locally

Stop the server. Set the following in PowerShell (the settings last for this terminal session):

```powershell
$env:ACCOUNT_MODE = 'multi'
$env:CONSTRAINT_STORAGE_DIR = "$PWD\private-store"
.\.venv\Scripts\python.exe backend\manage_accounts.py invite
.\.venv\Scripts\python.exe run.py
```

Open `http://127.0.0.1:8000/`, click **Sign in** in the header, then choose **Have an invite? Create an account**, enter the newly generated invitation, username and a unique password of at least 12 characters. The single-use invitation expires after 24 hours. Sign in to your workspace. The profile button opens save/restore, benchmark history, optional sandbox billing and sign-out. Theme preference is shared within the browser; scenario state uses account-specific session storage and can be explicitly saved server-side. It is not automatically uploaded. Use another invite and a separate browser profile to test a second account.

`backend/manage_accounts.py invite` creates another one-time invitation. Use the same storage environment as the service. `backend/manage_accounts.py plan USERNAME pro` grants a manual beta entitlement (no payment), and `free` reverses it. Per-account limits are 12 calls/day on Free and 24 on Pro, bounded by the **global** default 40/day. A shared provider account's own limits may be lower. There is one global inference run at a time, not a scalable multi-tenant worker fleet. The app has no automatic password reset or email verification; invitations are distributed privately by the operator. For a real public signup flow add verified email/recovery, abuse handling and account deletion before accepting strangers.

Existing local V10 datasets are left assigned to the local workspace. They are **not** made visible to newly registered users. Export/re-enter or explicitly migrate only your own authorized data; no automatic copy is performed.

## 3. Deploy the zero-cost demo first

Default `render.yaml` provisions a free preview web service with same-origin HTTPS, generated `BOOTSTRAP_INVITE` and a private SQLite path. No paid hosting resource is specified. A real cloud account and repository access are required; this archive does not deploy itself.

1. Run the local checks below. Create a **private** Git repository under an authorized account. Upload the extracted project, excluding `.env`, virtual environments, local databases, backups and credentials (check `git status` and `.gitignore` before committing).
2. In the authorized Render account choose **New > Blueprint**, connect that repository, and select `render.yaml`. Review the Free plan and resource summary before applying. The app uses `python run.py`, `/health` and a single process.
3. Set `OPENROUTER_API_KEY` securely only if live inference is wanted; otherwise use the app without inference. Read the generated `BOOTSTRAP_INVITE` in the service environment (do not publish it), register within 24 hours, then remove the bootstrap value from the environment when no longer needed. A fresh randomly generated value can seed a new one-use invite on restart if needed. Never put secrets in source, screenshots or frontend JavaScript.
4. Open the deployed HTTPS subdomain, confirm guest access and optional sign-in, check both themes, run the calculator, save a workspace, sign out and verify protected APIs fail. Check `/health`. Then perform the acceptance checks below using distinct test accounts.

**Free demo is disposable:** Render's free filesystem is ephemeral, including all SQLite files. It can reset on restart, deploy or idle spin-down. Do not store real customer data, collect money, or promise durable accounts on this tier. Cold starts are normal. See https://render.com/docs/free . Free-tier outbound bandwidth and provider limits still apply; verify your plan and usage. No paid fallback is allowed by the inference code.

## 4. Optional persistent beta (requires explicit hosting approval)

`render-persistent.example.yaml` is a separate **paid** example. It requests Starter compute and a 1 GB disk mounted at `/var/data`, with database files under `/var/data/constraint-data`. Review price/availability and approve charges with the account owner before using it. To deploy on this option, use that file as the Blueprint configuration (or configure equivalent resources in the dashboard). Do not apply it in addition to the free Blueprint unless you want both services. Estimated baseline from Render's published rates: $7/month compute + $0.25/month for a 1 GB disk, excluding tax, overages, domain, and optional inference. https://render.com/hosting/ghost and https://render.com/docs/disks . A disk-backed app is single-instance; backups and recovery drills are required. Dockerfile offers another single-instance host route with a mounted `/app-storage` directory and configured HTTPS reverse proxy. Use an authorized account; do not share keys or private data in a public repo.

For production-like hosting set `CONSTRAINT_DEPLOYMENT=1`, `ACCOUNT_MODE=multi`, `CONSTRAINT_STORAGE_DIR` to the persistent volume path, and exact HTTPS `WORKSPACE_ORIGIN` (or the Render-provided external URL). Set bootstrap invite privately. Keep the process behind HTTPS. Live public registration and horizontal scaling are intentionally disabled.

## 5. Billing (sandbox only)

The new billing implementation supports an optional one-time **test** unlock, with no live payments and no subscription renewal. It is disabled by default. It creates a Stripe Checkout sandbox session using a server-configured test price, checks ownership and payment status by retrieving the session server-side, and grants test Pro access only after a verified paid test session. Redirects alone never grant access. It rejects live secret keys and non-test responses. The workspace owner may grant manual Free/Pro pilot entitlements instead.

An authorized payment-account owner may configure `BILLING_MODE=test`, `STRIPE_TEST_SECRET_KEY` and `STRIPE_TEST_PRICE_ID` in a private server environment; use only sandbox test data. The profile dialog then shows sandbox checkout and manual reconciliation buttons. No real charges, recurring subscriptions, refund lifecycle, tax collection or production webhook automation are implemented. Real monetization requires an eligible responsible account owner, payment-provider approval, independent testing, legal/privacy/refund terms and explicit go-live authorization. Stripe's India agreement requires a parent/legal guardian or appropriate authorized representative where the account owner is a minor: https://stripe.com/legal/ssa/in .

## 6. Evidence and measured quality

Live model pricing/specifications come from OpenRouter's catalog. Catalog presence is not live endpoint availability. Quality, decoding speed and open-weights status remain unknown unless supported by evidence. `Evaluations > Workflow intelligence > Public evidence` provides a small source-checked reference seed (Qwen2.5 base/instruct publisher benchmarks and licenses, Phi-4 model-card license). It does not map scores across API variants or inject unrelated benchmark results into ranking. Source URLs and measurement context are stored in `data/public-evidence.json`. Private benchmark summaries persist per account and may be reviewed before applying evidence. Exact match and LLM judge grades are different measurements. First visible text is not internal reasoning TTFT; exact visible decoding speed remains unknown when not reported. No universal benchmark leaderboard has been imported. The default four models are visibly fictional examples.

## 7. Tests and operational checks

```powershell
npm test
.\.venv\Scripts\python.exe tests\qa_static.py
node tests\ui-root-dom.mjs
node tests\ui-lab-dom.mjs
Push-Location backend
..\.venv\Scripts\python.exe -m unittest discover -p 'test_*.py'
Pop-Location
```

Optional real Chromium checks: install Playwright in a separate dev environment, install its Chromium or set `CHROMIUM_PATH` to a local Chromium executable, and run `python tests/browser_release.py` and `python tests/browser_onboarding.py`. The supplied browser script was blocked by the current environment's administrator policy when opening localhost. Run the browser smoke and real inference acceptance checks on your machine before launch. GitHub Actions runs the engine, structural, DOM and backend tests. Docker image build and Render Blueprint validation are not verified by this release.

Release acceptance checklist:

- Both themes, mobile layout, chart modes and account dialog visually checked on desktop/mobile.
- Two distinct accounts: create dataset A, verify B cannot list/read/benchmark it; verify B cannot read/cancel A's jobs; sign out and confirm unauthorized access is blocked.
- Save and restore a workspace, run benchmark with non-sensitive data, check history; restart persistent service and verify records remain.
- Test a single current free model, then two distinct fixed free models; see live stream, individual errors and timing. Verify free-only provider settings, quotas and cancellation. Use a fixed judge for repeatability.
- Backup database, restore into a separate environment, test logins and isolation. Never send backup files to customers.
- Check HTTPS, no secrets or private files served, security headers, resource usage and error reporting. Review the code independently before open access.

Back up SQLite online using `python backend/backup.py <new-folder-outside-project>` with the same storage environment as the service. The backup uses SQLite's backup API and integrity checks. This is a collection of consistent individual DB snapshots, not an atomic cross-database snapshot; stop writes for a coordinated restore point. Store backups securely and test restores offline. For a restore, stop the service, back up the existing directory, replace the respective DB files from a trusted backup and restart; restored sessions may be valid until expiry, so invalidate old sessions if necessary. No backup scheduler or automatic external backup destination is enabled.

## 8. What's not certified / deferred

Cloud deployment must be executed in your authorized hosting account; no public URL has been provisioned. Live OpenRouter and Stripe sandbox tests require authorized provider accounts and are not covered by the offline tests. External security review and browser visual review remain mandatory. The free plan is not durable; the paid persistent example is not activated. The evidence library is intentionally small and historic; coverage and independently measured workload quality remain incomplete. This release does not include automated live billing, broad open signup, email recovery, multi-instance workers, customer support/privacy workflows or Next.js migration. Keeping vanilla JS is intentional to avoid unnecessary migration and hosting cost.

# Constraint V9 — the working frontend

Plain HTML, CSS and JavaScript. No frontend package installation, paid UI kit, remote fonts or build process required.

## Start here

Extract the ZIP into a **new folder**. This is a complete runnable project, not a CSS overlay. Keep your earlier project as a backup.

From the extracted `constraint-v9` folder, run:

```powershell
python serve_frontend.py
```

Open **http://localhost:5500**. On Windows you can also double-click `start_frontend.bat`. Stop an older server on port 5500 first. If you still see an old design, press **Ctrl+Shift+R** and check the folder served by your terminal.

The standalone `constraint-v9-preview.html` file supplied alongside the ZIP contains the same frontend in one file. Download it and open it in your browser for an immediate interactive preview. The calculator works without a server; live AI operations still need the backend. Use the project on port 5500 for the intended backend connection and CORS configuration.

## What changed

- **Dark mode:** charcoal surfaces, cyan/blue accents, a three-column constraint/chart/recommendation workspace, and compact navigation based on your chosen screenshots.
- **Light mode:** dark framing, an ivory analysis surface, stronger typography and the same working layout. Theme choice persists locally.
- **Select:** live constraints, workload presets, adjustable ranking priorities, recommendation, alternatives, explicit rejected/unknown models and editable evidence.
- **Charts:** cost/quality, response/quality, cost/response and a rotatable 3D scatter plot. Hover or focus a point for metrics; click to select. Drag the 3D plot or use arrow keys; R resets it.
- **Compare:** select 2–6 models, search your workspace or the public catalog, inspect a side-by-side table, add or edit model evidence and export results.
- **Playground:** choose real free endpoints, send a shared prompt, compare readable answers, optionally judge them, see elapsed time and actual completed-call progress, and cancel a run.
- **Evaluations:** build golden datasets using ordinary question/reference fields; optionally import JSON; save and select datasets; run bounded benchmarks; generate local decision briefs and hypothetical routing scenarios.
- **Motion:** restrained transitions, selected-point movement, a subtle recommendation hover effect and visible running indicators. Toggle motion in the footer. Operating-system reduced-motion settings are respected.
- **Accessibility:** keyboard controls, visible focus, labeled fields, readable empty/error states and contained table/code scrolling on smaller screens.

## Add the AI backend when needed

The local calculator, charts, comparisons and deterministic decision briefs work without a backend or API key.

The included backend preserves the repaired FastAPI implementation. In a second terminal:

```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Create `backend/.env` using `.env.example`, or copy your existing `.env` into this **new** backend folder. Keep your key out of the frontend:

```text
OPENROUTER_API_KEY=your_key_here
JUDGE_MODEL=openrouter/free
```

Do not overwrite an existing key file. Your previous datasets stay in the earlier backend database; if you want them here, stop both backends first and copy your existing `datasets.sqlite3` file into this backend folder. The database is created automatically when datasets are saved.

In **Playground**, check the connection and load the model catalog. A registry listing does not guarantee the endpoint is currently available. The bundled gateway permits only free endpoints and reports individual provider failures. A key, provider quotas and available free endpoints are still required for generation/judging. No external model calls were made while preparing this delivery.

One selected real model is a prompt test. Two to six distinct model IDs form a comparison. The free router may resolve to the same underlying provider model; results show the actual returned model. Benchmark runs are capped at 24 generation-plus-judge calls.

## Read the evidence correctly

**Atlas, Nova, Arc and Sage are fictional examples.** Their prices and scores demonstrate the calculator. They cannot answer real prompts. “Test in playground” explains this and takes you to the real model selector.

Catalog data supplies model listings and prices. It does not supply a comparable task-quality score, first-token timing, generation speed or verified open-weights status. These remain unknown until you add evidence. Unknown metrics are never silently changed to zero.

Cost is input tokens × input price plus output tokens × output price. Response time is first-token delay plus response tokens / generation speed. These estimates exclude caching, tools, reasoning-token billing, concurrency, self-hosting infrastructure and routing overhead. Quality scores need a consistent scale and evaluation method to be comparable.

Hard limits filter models before ranking. Balanced weights are quality 40%, cost 30%, response 30%. Pareto rings mark qualified candidates not dominated on all three objectives. Chart shading shows only the two plotted limits; the context and open-weights checks still apply.

Decision briefs require known prices, quality, timing, context and open-weights status. AI brief generation is optional and does not overwrite the deterministic shortlist if it fails. Routing is a hypothetical workload split, not live traffic switching. Judge scores are subjective evaluations, not measured accuracy.

## Files you can learn from

| File | Purpose |
| --- | --- |
| `index.html` | App shell, navigation, constraints and dialogs |
| `style.css` | Both approved themes, layout and responsive styles |
| `app.js` | Calculator UI, model editing, comparison and exports |
| `charts.js` | Data-driven SVG charts and 3D projection |
| `engine/index.js` | Validation, arithmetic, hard constraints, ranking and Pareto |
| `data/models.js` | Clearly labeled example models and defaults |
| `lab.js`, `lab.css` | Playground, datasets, benchmarks and decision briefs |
| `backend/` | Optional local FastAPI service |
| `serve_frontend.py` | Local server that exposes only public frontend files |

New model evidence and workspace preferences are saved in this browser's local storage. They are not a cloud account or team database. Export a scenario JSON to keep a portable copy. Golden datasets are saved by the backend in SQLite.

## Verification and limits

Executed checks cover calculator arithmetic, hard constraints, Pareto filtering, missing data, theme state, model editing, safe text rendering, comparison, exports, visible job progress, dataset validation and partial API failures. Provider calls were mocked.

**Actual browser rendering was not verified in this environment:** the browser executable was unavailable and its normal download was blocked. Responsive rules and asset wiring were checked at source level; the standalone preview lets you review the shipped frontend directly. No generated design image is being presented as an implementation screenshot.

Optional checks if Node and Python are installed:

```powershell
npm test
node tests/ui-root-dom.mjs
node tests/ui-lab-dom.mjs
python tests/qa_static.py
```

`tests/ui-browser.mjs` is an optional real-browser smoke check with a mocked API. It requires Playwright and its Chromium browser. It does not call real models.

Local frontend hosting costs **$0**. No domain or cloud hosting is needed to run this version. The optional backend is for local development; authentication, shared-user quotas and production deployment are separate work.

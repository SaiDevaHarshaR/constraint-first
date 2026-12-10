# Constraint First V7 — Playground & interface repair

This is an **upgrade for your existing project**. Merge these files into the folder that already contains `engine/index.js` and `data/models.json`.

## Install

1. Stop both running servers with **Ctrl+C** and back up your project.
2. Copy the contents of this upgrade into your project. Replace matching frontend and backend code files.
3. Keep `engine/`, `data/`, `tests/`, `package.json`, `backend/.env`, and `backend/datasets.sqlite3`. This archive contains no credentials, database, or replacement engine files.

### Terminal 1 — backend

From your project root in PowerShell:

```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Activate your existing virtual environment first if you use one. To create one, run `python -m venv venv` in `backend`, then use `venv\Scripts\python.exe` instead of `python` in the two commands above. This avoids changing PowerShell execution policy.

Keep your OpenRouter key in `backend/.env`. Only if that file does not exist, copy `.env.example` to `.env` and add your key there. Restart the backend after changing it. Never put the key in frontend code.

### Terminal 2 — frontend

From your project root:

```powershell
python serve_frontend.py
```

Open **http://localhost:5500** and press **Ctrl+Shift+R**. This static server serves frontend files, model data and the engine; backend code, credentials and the dataset database are outside its routes. API docs: http://localhost:8000/docs.

Use one backend worker. Restarting it stops in-memory jobs. Saved datasets remain in SQLite.

## What changed

### Single-model tests and comparisons

Model A and Model B are fictional calculator examples. One qualifying recommendation does not mean only one model was evaluated. Their metrics support specification comparisons; they cannot answer live prompts.

In AI Lab, **one selected entry runs a prompt test**. Two to six distinct entries compare the same prompt. Duplicate IDs are rejected. The free router can resolve to another model, so responses identify the requested entry and actual model when different. If two entries resolve to the same model, the result warns you: those are not two independent model choices.

### Prompt studio

- Animated running panel, elapsed time, real completed-call counts, progress and Cancel.
- Finished responses survive cancellation. An upstream request already received may still count against its quota.
- Readable answer cards with headings, lists, tables, code blocks, Copy, Expand and JSON export.
- Specific errors for missing/invalid keys, rate limits, unavailable endpoints, timeouts and empty answers. Other successful answers stay visible.
- Truncated answers are labeled. Missing usage, costs and judge scores remain unknown.
- Only free text entries are offered for inference. Paid IDs are blocked; prompt/completion routing prices are capped at zero. No automatic retries or paid fallback.

### Evaluation sets

Enter a name, **Question**, and **Expected answer / reference**. Save the set; it is automatically selected for benchmarking. Then select models in Prompt studio and click **Run benchmark**.

The dropdown explains empty, unselected and offline states. JSON import is optional and gives readable validation errors. **Load sample set** inserts two editable examples. The same data is in `examples/networking-basics.json`.

The request count is shown before running: `cases × models × 2` (generation plus judge), capped at 24. A failed generation skips its judge. Partial results remain visible; incomplete models are excluded from the complete benchmark ranking.

### Decision studio

The shortlist uses complete calculator evidence and the calculator's normalized ranking weights. It shows names, estimated metrics, demo labels and specific rejection reasons. The deterministic shortlist appears before the optional AI brief and survives an AI failure.

Routing remains a hypothetical traffic split. Every branch with a nonzero share must satisfy hard quality, latency, context and open-weights requirements. Cost uses the same token mix for both branches. No classifier or live traffic switching is implemented.

### Design

Dark/light palettes, CSS 3D orbital illustrations, subtle cursor glow, animated response entrances, loading skeletons, responsive answer cards and scrollable code blocks. **Motion on/off** controls decorative motion. Operating-system reduced-motion preferences are respected. The existing calculator and tradeoff charts remain available.

## Quick first check

1. Check the backend connection in AI Lab.
2. Load free models, select **one**, enter a short prompt and click **Run prompt**. This tests generation separately from judging.
3. If it succeeds, select another distinct entry and click **Compare answers**.
4. Load the sample evaluation set, save it and benchmark one model: at most four provider calls for two cases.
5. Use **Build shortlist** before requesting the optional AI interpretation.

For **API key not configured**, update the backend environment file and restart Uvicorn. If the old design remains visible, hard refresh and confirm that the files were copied into the folder served on port 5500.

## Accuracy and costs

The frontend uses no paid libraries, downloaded 3D assets or paid hosting. Local hosting costs $0. Public listings are not availability checks: free endpoints still have quotas and can reject requests. See OpenRouter's [free-model guidance](https://openrouter.ai/docs/guides/routing/model-variants/free) and [error reference](https://openrouter.ai/docs/api-reference/errors-and-debugging).

The catalog does not supply complete quality/latency evidence. Missing values are not invented or replaced with zero. A single prompt's judge score is not copied into general model quality. Judge scores are subjective and reference-dependent. `JUDGE_MODEL=openrouter/free` can change the evaluator between calls; configure a current fixed free model ID for more comparable runs.

Live prompts, expected answers and briefing evidence go to external providers. This local build has no authentication or team isolation. Datasets are stored locally; completed jobs expire from memory and are not permanent benchmark history. Export playground results to retain them.

## Verification

```powershell
cd backend
python -m unittest -v test_api
```

27 backend regression tests pass with mocked providers. Another 20 independent backend tests and a mocked-DOM frontend check cover errors, ranking, job progress, cancellation, datasets and the repaired interactions. JavaScript syntax, HTML control references and the frontend server's public-file boundaries were checked. No live inference calls or credits were used. Visual rendering was not verified in an actual browser: browser access to the local build was unavailable.

## Main files

| Files | Purpose |
| --- | --- |
| `index.html`, `style.css` | Main workspace and calculator |
| `shell-motion.css`, `shell-motion.js` | Orbital hero and decorative motion controls |
| `lab.css`, `playground.js` | Prompt studio, datasets, progress, answers and recommendations |
| `app.js` | Engine integration, charts and evidence bridge |
| `backend/main.py`, `backend/jobs.py` | API routes, polling and cancellation |
| `backend/gateway.py`, `backend/errors.py` | Free-model calls and actionable errors |
| `backend/judge.py`, `backend/benchmark.py` | Evaluation and benchmarking |
| `backend/registry.py`, `backend/datasets.py` | Catalog cache and local dataset storage |
| `backend/recommendations.py`, `backend/schemas.py` | Ranking, routing and validation |
| `serve_frontend.py` | Local frontend-only HTTP server |

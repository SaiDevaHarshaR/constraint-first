# Constraint First V6 — AI lab upgrade
Merge this folder into your existing constraint-first project. Back up first. Keep engine/, data/, tests/, package.json, and backend/.env. This upgrade includes the V5 frontend and new Python backend. It does not include your local engine or actual API key.

## Windows startup
From project root:
```
cd backend
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
If venv does not exist, first run `python -m venv venv`. Copy `.env.example` to `.env` only if no `.env` exists; set your existing eligible OpenRouter key there. Never commit it. From a separate terminal at project root: `python -m http.server 5500 --bind 127.0.0.1`. Open http://localhost:5500 and Ctrl+Shift+R. API docs: http://localhost:8000/docs.

## Workflow
AI Lab: Load live models, select 2–6 distinct free variants, enter non-sensitive prompt, Compare or Compare + judge. Golden datasets: save JSON cases with prompt and reference; refresh/select dataset; benchmark using AI Lab selection. Recommendations: first run existing calculator with complete model evidence; shortlist or request AI interpretation. Routing: choose easy share and simulate model pairs.

## Boundaries
Local development only. No authentication or multi-tenant isolation, no public deployment. SQLite stores datasets locally in plaintext; never enter patient, client, personal or confidential information. Inference sends prompts/reference answers to external services. API enforces free IDs only. Free quotas and errors still apply; benchmark cap 24 calls, no automatic retries. Judge defaults to rotating free router; choose a fixed available free judge in .env for better consistency. Scores are subjective, not accuracy guarantees. Benchmarks are synchronous and results are returned rather than stored. Routing estimates use same workload mix and aggregate scores as proxies for difficulty-specific scores; no real classifier or traffic router. Recommendations use quality-first ordering rather than the existing weighted ranking; the original dashboard remains unchanged. No automatic transfer of single-prompt scores into the catalog. Tests mock provider calls and do not validate live API or browser behavior. Run `python -m unittest -v test_api` from backend.

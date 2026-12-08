# Constraint First V5 - frontend update

Replace `index.html`, `style.css`, and `app.js` in your existing `constraint-first` project. Keep `engine/`, `data/`, `tests/`, and `package.json` unchanged. Run `python -m http.server 5500` in the project directory and open http://localhost:5500/. Hard refresh if needed.

V5 retains the V4 local-storage key for saved custom models. Its default catalog comes from your existing `data/models.json`. The two original demo IDs are treated as fictional; switch off Include demo models when evaluating actual models. Search in Model Lab fetches OpenRouter's public model catalog, which lists provider-specific token prices and context windows. Unknown quality, latency, and open-weights evidence is not invented. Add the missing comparable measurements in the model registry before ranking those entries.

The app is static, uses no paid APIs or new dependencies, and does not run LLM inference. The hero visual is a schematic; tradeoff explorer charts use computed data. Cost estimates exclude cache discounts, reasoning-token distinctions, additional fees and infrastructure; scenario task-success rates are user assumptions. No credentials should be placed in browser code.

Validation: JavaScript syntax check passed. Chromium layout and interaction checks used a reconstructed engine-contract fixture based on the shared code and a mocked public catalog response, with assets loaded inline because browser navigation was blocked in the test environment. The user's actual local engine, live catalog request, and persistence across browser reloads were not directly verified.

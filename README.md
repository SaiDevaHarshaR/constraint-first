# Constraint V8 — The Model Observatory

A full frontend redesign for the existing Constraint First calculator.

## See the design first

Open `constraint-v8-design-preview.html` in your browser. It includes the actual V8 styles, animation and layout without needing Python or an API key. Its model metrics and answer cards are explicitly labeled fictional examples. It is a design preview; use the project for real calculations and model calls.

## Apply V8 to your project

1. Stop the frontend server with Ctrl+C and back up your current project folder.
2. Extract this ZIP and copy its contents into the existing `constraint-first` folder. Replace matching files.
3. Keep your `engine/`, `data/`, `tests/`, `package.json`, `backend/.env`, and saved dataset database.
4. From the project root, run:

```powershell
python serve_frontend.py
```

Open **http://localhost:5500** and press **Ctrl+Shift+R**.

You should immediately see a left navigation rail on desktop, an orange **OBSERVATORY / V8** badge, the heading **The right model. Within your limits.**, and an animated neural cube. If these are absent, check that port 5500 serves the project folder containing the new `index.html`.

The two new stylesheet files must be beside `index.html`: **interface-v8.css** and **lab-v8.css**. They replace the earlier theme rather than layering small overrides on it. `workspace-v8.js` adds the animated hero, navigation and overview summaries. The new frontend server serves all three filenames.

## Main visual changes

- **Navigation:** fixed desktop sidebar, compact tablet rail, collapsible mobile navigation and clear destinations for every feature.
- **New palette:** graphite panels with orange actions and ice-blue details; warm cream and white in light mode.
- **New first screen:** large editorial headline, a perspective-rendered neural lattice, floating metric labels and a four-part summary of your actual inputs.
- **Constraint builder:** two inset panels for limits and monthly usage, larger numeric controls, stronger spacing and clearer actions.
- **Results:** a prominent recommendation, separate evidence totals, contained model cards and readable status labels.
- **Catalog and charts:** larger search field, provider pills, comparison slots, restyled tables, chart tabs and a separate inspector.
- **AI Lab:** a new layered 3D compute illustration, inset prompt editor, larger answers, clear code blocks and a prominent running strip.
- **Datasets and decisions:** redesigned editor, benchmark launch panel, recommendation cards and routing results.
- **Motion:** slow neural rotation, moving data pulses, pointer response and restrained section entrances. Motion can be switched off and respects the operating system's reduced-motion preference.

The neural artwork is decorative and is not benchmark data. No graphics libraries, downloaded assets, font services or paid APIs are used by the design.

## Backend

This uses the V7 backend and preserves its fixes. If it is already running, the new interface connects to it on port 8000. To start it from the project root:

```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Use your existing virtual environment if applicable. Your API key stays in `backend/.env`. Only copy `.env.example` if you do not already have an environment file.

The calculator's saved specifications and live prompt tests are distinct. Fictional Model A/B cannot answer prompts. One real model runs a prompt test; two to six distinct entries compare answers. A listed free endpoint can still be unavailable or rate limited; errors appear on the corresponding result card.

## Checks and limits

- HTML IDs, labels, navigation targets and asset references checked.
- All JavaScript syntax checked, including the new animation module.
- Existing dataset, running-state, answer-formatting, cancellation and recommendation interactions checked with a mocked DOM and API.
- Responsive rules, chart selectors, theme contrast and reduced-motion rules checked at source level.
- No live inference calls or credits used for this update.
- Actual browser rendering was unavailable in the build environment. The standalone preview lets you inspect the shipped CSS directly on your computer.

Local hosting costs **$0**. This package is an upgrade and expects your existing `engine/` and `data/models.json`; it does not replace your engine or provide new benchmark evidence.

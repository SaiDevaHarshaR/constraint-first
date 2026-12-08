import { runCalculator } from "./engine/index.js";
const response = await fetch("./data/models.json");
const models = await response.json();
const form = document.getElementById("calculator-form");
console.log("App.js loaded successfully");
form.addEventListener("submit", (event) => {
    event.preventDefault();
    document.getElementById("errors").textContent = "";
    console.log("Submit button clicked");
    const constraints = {
    budget: document.getElementById("budget").valueAsNumber,
    minQuality: document.getElementById("quality").valueAsNumber,
    maxLatency: document.getElementById("maxLatency").valueAsNumber,
    requiredContext: document.getElementById("requiredContext").valueAsNumber,
    requiresOpenWeights: document.getElementById("requireOpenWeights").checked
};

    // TODO 2: Collect workload
    const workload = {
    inputTokens: document.getElementById("inputTokens").valueAsNumber, // Read inputTokens
    outputTokens: document.getElementById("outputTokens").valueAsNumber, // Read outputTokens
    avgResponseTokens: document.getElementById("avgRespTokens").valueAsNumber // Read avgRespTokens
};
const result = runCalculator(models, constraints, workload);

if (result.success) {
    renderResults(result);
    renderRejectedModels(result);
  
} else {
    document.getElementById("results").replaceChildren();
    document.getElementById("errors").textContent =
        result.errors.join(" | ");
}
});
function renderResults(result) {
    const container = document.getElementById("results");
    container.replaceChildren();

    const heading = document.createElement("h2");
    heading.textContent = "Recommended Models";
    container.appendChild(heading);
    const paretoIds = new Set(
    result.paretoFrontier.map(item => item.model.id)
);
    result.rankedModels.forEach(item => {
        const card = document.createElement("div");

        card.textContent = `${item.model.name} |
            Cost: $${item.monthlyCost.toFixed(2)} |
            Quality: ${item.model.quality_score} |
            Latency: ${item.estimatedLatency.toFixed(2)}s`;
        if (paretoIds.has(item.model.id)) {
    const badge = document.createElement("span");
    badge.textContent = " | Pareto Optimal";
    badge.className = "pareto-badge";
    card.appendChild(badge);
}
        container.appendChild(card);
    });
}
function renderRejectedModels(result) {
    const container = document.getElementById("results");

    const heading = document.createElement("h2");
    heading.textContent = "Rejected Models";
    container.appendChild(heading);

    result.unqualifiedModels.forEach(item => {
        const card = document.createElement("div");

        card.textContent = `${item.model.name} |
            Failed: ${item.failedConstraints.join(", ")}`;

        // Explanations
        const list = document.createElement("ul");

        item.explanations.forEach(explanation => {
            const li = document.createElement("li");
            li.textContent = explanation;
            list.appendChild(li);
        });

        card.appendChild(list);

        // Constraint relaxation
        const suggestions = document.createElement("ul");
        const r = item.relaxations;

        function addSuggestion(message) {
            const li = document.createElement("li");
            li.textContent = message;
            suggestions.appendChild(li);
        }

        if (r.budget > 0)
            addSuggestion(`Increase budget by $${r.budget.toFixed(2)}`);

        if (r.quality > 0)
            addSuggestion(`Reduce minimum quality by ${r.quality} points`);

        if (r.latency > 0)
            addSuggestion(`Increase latency limit by ${r.latency.toFixed(2)}s`);

        if (r.context > 0)
            addSuggestion(`Reduce context requirement by ${r.context} tokens`);

        if (item.failedConstraints.includes("requiresOpenWeights"))
            addSuggestion("Allow closed-weight models.");

        card.appendChild(suggestions);
        container.appendChild(card);
    });
}

const themeToggle = document.getElementById("theme-toggle");
const root = document.documentElement;

const savedTheme = localStorage.getItem("theme");

root.dataset.theme = savedTheme ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark" : "light");

function updateThemeButton() {
    themeToggle.textContent =
        root.dataset.theme === "dark"
            ? "☀ Light mode"
            : "☾ Dark mode";
}

themeToggle.addEventListener("click", () => {
    root.dataset.theme =
        root.dataset.theme === "dark" ? "light" : "dark";

    localStorage.setItem("theme", root.dataset.theme);
    updateThemeButton();
});

updateThemeButton();
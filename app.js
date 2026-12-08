import { runCalculator } from "./engine/index.js";

const response = await fetch("./data/models.json");
const models = await response.json();

const form = document.getElementById("calculator-form");

form.addEventListener("submit", (event) => {
    event.preventDefault();

    // TODO 1: Collect constraints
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
    outputTokens: document.getElementById("oututTokens").valueAsNumber, // Read outputTokens
    avgResponseTokens: document.getElementById("avgRespTokens").valueAsNumber // Read avgRespTokens
};

    // TODO 3: Call runCalculator()

    // TODO 4: Print results to console
});
const constraints = {
    budget: document.getElementById("budget").valueAsNumber,

    // Complete the remaining properties
};

const result = runCalculator(models, constraints, workload);
console.log(result);
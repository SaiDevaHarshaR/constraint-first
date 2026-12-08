import { runCalculator } from "./engine/index.js";

const response = await fetch("./data/models.json");
const models = await response.json();
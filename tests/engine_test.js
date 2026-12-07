import { test } from "node:test";
import assert from "node:assert/strict";
import { runCalculator } from "../engine/index.js";
import { readFileSync } from "node:fs";

const models = JSON.parse(
    readFileSync(
        new URL("../data/models.json", import.meta.url),
        "utf8"
    )
);

const constraints = {
    budget: 20,
    minQuality: 70,
    maxLatency: 5,
    requiredContext: 32000,
    requiresOpenWeights: false
};

const workload = {
    inputTokens: 10000000,
    outputTokens: 1000000,
    avgResponseTokens: 100
};

test("Calculator runs successfully", () => {
    const result = runCalculator(
        models, constraints, workload
    );

    assert.equal(result.success, true);
});
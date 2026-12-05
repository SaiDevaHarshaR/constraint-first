import { test } from "node:test";
import assert from "node:assert/strict";
import { dominates, getParetoFrontier } from "../engine/pareto.js";

function createModel(id, quality, cost, latency) {
    return {
        model: { id, quality_score: quality },
        monthlyCost: cost,
        estimatedLatency: latency
    };
}

const A = createModel("A", 80, 10, 2);
const B = createModel("B", 90, 20, 3);
const C = createModel("C", 75, 15, 4);
const D = createModel("D", 95, 30, 1);
const E = createModel("E", 90, 10, 2);

test("A dominates C", () => {
    assert.equal(dominates(A, C), true);
});

test("A does not dominate B", () => {
    assert.equal(dominates(A, B), false);
});

test("A model cannot dominate itself", () => {
    assert.equal(dominates(A, A), false);
});

test("Identifies Pareto Frontier", () => {
    assert.deepEqual(
        getParetoFrontier([A, B, C, D]),
        [A, B, D]
    );
});

test("Identifies updated Pareto Frontier with E", () => {
    assert.deepEqual(
        getParetoFrontier([A, B, C, D, E]),
        [D, E]
    );
});

test("Handles empty model list", () => {
    assert.deepEqual(getParetoFrontier([]), []);
});
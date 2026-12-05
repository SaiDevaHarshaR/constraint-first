import { test } from "node:test";
import assert from "node:assert/strict";
import { validateConstraints } from "../engine/validation.js";

const validConstraints = {
    budget: 100,
    minQuality: 80,
    maxLatency: 3,
    requiredContext: 32000,
    requiresOpenWeights: false
};

test("Accepts valid constraints", () => {
    assert.deepEqual(validateConstraints(validConstraints), []);
});

test("Rejects invalid budgets", () => {
    for (const budget of [-10, 0, Infinity, NaN, "100"]) {
        const errors = validateConstraints({
            ...validConstraints, budget
        });

        assert.equal(errors.length, 1);
    }
});

test("Rejects invalid quality", () => {
    for (const minQuality of [-1, 101, NaN]) {
        assert.equal(validateConstraints({
            ...validConstraints, minQuality
        }).length, 1);
    }
});

test("Rejects invalid latency", () => {
    assert.equal(validateConstraints({
        ...validConstraints, maxLatency: 0
    }).length, 1);
});

test("Rejects invalid context", () => {
    assert.equal(validateConstraints({
        ...validConstraints, requiredContext: 10.5
    }).length, 1);
});

test("Rejects non-boolean open weights", () => {
    assert.equal(validateConstraints({
        ...validConstraints, requiresOpenWeights: "true"
    }).length, 1);
});

test("Detects multiple invalid constraints", () => {
    const errors = validateConstraints({
        budget: -100,
        minQuality: 120,
        maxLatency: 0,
        requiredContext: -1,
        requiresOpenWeights: "yes"
    });

    assert.equal(errors.length, 5);
});
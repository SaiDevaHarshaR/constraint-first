export function calculateCost(model, inputTokens, outputTokens) {
    const inputCost =
        (inputTokens / 1000000) * model.input_price_per_million;

    const outputCost =
        (outputTokens / 1000000) * model.output_price_per_million;

    return inputCost + outputCost;
}
export function calculateCost(model, inputTokens, outputTokens) {
    const inputCost =
        (inputTokens / 1000000) * model.input_price_per_million;

    const outputCost =
        (outputTokens / 1000000) * model.output_price_per_million;

    return inputCost + outputCost;
}

export function calculateLatency(model, outputTokens) {
    // TODO: Convert TTFT into seconds
    const ttft2secs = model.ttft_ms / 1000;
    // TODO: Calculate generation time
    const generation_time =  outputTokens / model.output_tokens_per_second
    // TODO: Return total latency in seconds
    return  ttft2secs + generation_time
}
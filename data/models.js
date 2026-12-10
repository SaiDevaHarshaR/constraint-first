// Fictional examples for exploring the calculator. These are not live model IDs.
export const SAMPLE_MODELS = [
  { id: 'demo/atlas', name: 'Atlas', provider: 'Example', demo: true, source: 'Illustrative sample', input_price_per_million: 3.5, output_price_per_million: 10, quality_score: 92, ttft_ms: 100, output_tokens_per_second: 50, context_window: 128000, open_weights: false },
  { id: 'demo/nova', name: 'Nova', provider: 'Example', demo: true, source: 'Illustrative sample', input_price_per_million: 2, output_price_per_million: 8, quality_score: 85, ttft_ms: 800, output_tokens_per_second: 50, context_window: 64000, open_weights: true },
  { id: 'demo/arc', name: 'Arc', provider: 'Example', demo: true, source: 'Illustrative sample', input_price_per_million: 5, output_price_per_million: 12, quality_score: 90, ttft_ms: 1000, output_tokens_per_second: 50, context_window: 32000, open_weights: false },
  { id: 'demo/sage', name: 'Sage', provider: 'Example', demo: true, source: 'Illustrative sample', input_price_per_million: 7, output_price_per_million: 18, quality_score: 94, ttft_ms: 700, output_tokens_per_second: 62.5, context_window: 128000, open_weights: true }
];

export const DEFAULT_CONSTRAINTS = { budget: 100, minQuality: 80, maxLatency: 5, requiredContext: 32000, requiresOpenWeights: false };
export const DEFAULT_WORKLOAD = { inputTokens: 10000000, outputTokens: 1000000, avgResponseTokens: 200 };

/**
 * Gemini API pricing, for client-side cost ESTIMATION only (this is not a
 * real billing figure — see README-DIGESTS.md "Cost tracking" section).
 *
 * Source: https://ai.google.dev/gemini-api/docs/pricing (redirects to
 * https://aistudio.google.com/docs/pricing), read 2026-11-30. Figures are
 * per 1,000,000 tokens, standard (non-batch) paid tier, USD. Google states
 * a rate change effective 2027-01-01 — update PRICING_EFFECTIVE_2027 below
 * (and flip which table is active) once that date arrives, or re-check the
 * page if it changes before then.
 */

export interface ModelPricing {
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
}

// Effective through 2026-12-31.
const PRICING_2026: Record<string, ModelPricing> = {
  "gemini-3.8-flash": { inputPerMTokUsd: 0.75, outputPerMTokUsd: 3.75 },
  "gemini-3.5-flash-lite": { inputPerMTokUsd: 0.3, outputPerMTokUsd: 2.5 },
};

// Effective from 2027-01-01 (per the pricing page, read 2026-11-30 — verify
// again closer to the date in case Google revises it before then).
const PRICING_2027: Record<string, ModelPricing> = {
  "gemini-3.8-flash": { inputPerMTokUsd: 1.5, outputPerMTokUsd: 7.5 },
  "gemini-3.5-flash-lite": { inputPerMTokUsd: 0.3, outputPerMTokUsd: 2.5 }, // unchanged per the page
};

function activeTable(atDate: Date): Record<string, ModelPricing> {
  return atDate.getTime() >= Date.UTC(2027, 0, 1) ? PRICING_2027 : PRICING_2026;
}

/**
 * Estimate USD cost from token counts. Returns null (rather than a guessed
 * number) if the model isn't in the table — callers should store null/omit
 * the field rather than silently showing $0.00.
 */
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  at: Date = new Date()
): number | null {
  const table = activeTable(at);
  const p = table[model];
  if (!p) return null;
  return (inputTokens / 1_000_000) * p.inputPerMTokUsd + (outputTokens / 1_000_000) * p.outputPerMTokUsd;
}

/**
 * Shared Gemini client for AIx Daily's crawler/digest Cloud Functions.
 *
 * Uses the official `@google/genai` SDK (NOT the deprecated
 * `@google/generative-ai` package) against the Gemini API (Google AI Studio
 * key), not Vertex AI.
 *
 * Add to functions/package.json dependencies: "@google/genai": "^1.0.0"
 * (check npm for the latest 1.x at install time).
 */
import { GoogleGenAI } from "@google/genai";
import { defineSecret } from "firebase-functions/params";
import { estimateCostUsd } from "./pricing";

export const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = GEMINI_API_KEY.value();
    if (!apiKey || apiKey === "placeholder") {
      throw new Error(
        "GEMINI_API_KEY secret is not set to a real key yet. Run: " +
          "firebase functions:secrets:set GEMINI_API_KEY"
      );
    }
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

// Default model: good quality/cost balance for daily digest summarization.
// Cheaper option for high-volume/simple tasks: "gemini-3.5-flash-lite".
export const DEFAULT_MODEL = "gemini-3.8-flash";

/**
 * Token usage for one logical digest-build call (may span more than one
 * underlying API call, e.g. the JSON-repair retry in generateJson — in that
 * case token counts are SUMMED across both so cost tracking reflects what
 * was actually spent, not just the final successful call).
 */
export interface GeminiUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** null if the model isn't in pricing.ts's table — never a guessed number. */
  estimatedCostUsd: number | null;
}

function toUsage(model: string, responses: Array<{ usageMetadata?: unknown }>): GeminiUsage {
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  for (const r of responses) {
    const u = r.usageMetadata as
      | { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
      | undefined;
    inputTokens += u?.promptTokenCount ?? 0;
    outputTokens += u?.candidatesTokenCount ?? 0;
    totalTokens += u?.totalTokenCount ?? 0;
  }
  return {
    model,
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedCostUsd: estimateCostUsd(model, inputTokens, outputTokens),
  };
}

/**
 * Ask Gemini to produce JSON matching a hand-described shape. We don't use
 * the SDK's strict `responseSchema` here (keeps this helper source-agnostic
 * across very different digest shapes); instead we request
 * responseMimeType: "application/json" and parse the result, retrying once
 * on a parse failure by asking Gemini to fix its own output.
 */
export async function generateJson<T = unknown>(opts: {
  systemInstruction: string;
  prompt: string;
  model?: string;
  maxOutputTokens?: number;
}): Promise<{ data: T; usage: GeminiUsage }> {
  const ai = getClient();
  const model = opts.model ?? DEFAULT_MODEL;

  const call = async (promptText: string) =>
    ai.models.generateContent({
      model,
      contents: promptText,
      config: {
        systemInstruction: opts.systemInstruction,
        responseMimeType: "application/json",
        maxOutputTokens: opts.maxOutputTokens ?? 8192,
      },
    });

  const first = await call(opts.prompt);
  const firstText = first.text ?? "";
  try {
    return { data: JSON.parse(firstText) as T, usage: toUsage(model, [first]) };
  } catch (err) {
    // One repair attempt: hand the broken output back and ask for valid JSON.
    const repaired = await call(
      `The following was supposed to be valid JSON but failed to parse ` +
        `(error: ${(err as Error).message}). Return ONLY corrected valid JSON, ` +
        `no markdown fences, no commentary:\n\n${firstText}`
    );
    return { data: JSON.parse(repaired.text ?? "") as T, usage: toUsage(model, [first, repaired]) };
  }
}

/** Plain-text generation (no JSON parsing) for cases that don't need structure. */
export async function generateText(opts: {
  systemInstruction: string;
  prompt: string;
  model?: string;
  maxOutputTokens?: number;
}): Promise<{ text: string; usage: GeminiUsage }> {
  const model = opts.model ?? DEFAULT_MODEL;
  const ai = getClient();
  const res = await ai.models.generateContent({
    model,
    contents: opts.prompt,
    config: {
      systemInstruction: opts.systemInstruction,
      maxOutputTokens: opts.maxOutputTokens ?? 4096,
    },
  });
  return { text: res.text ?? "", usage: toUsage(model, [res]) };
}

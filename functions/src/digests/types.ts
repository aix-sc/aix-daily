/**
 * Simplified v1 digest schema (Gemini-only, aix-daily-prod).
 *
 * This is deliberately NOT a byte-for-byte copy of the old claude.ai
 * artifact's per-source schema (which was produced by a Claude Opus agent
 * doing 10-30+ web reads per run, with elaborate per-source fields like
 * hf's papers/models/datasets/spaces/launches/threads or hn's
 * stories/people/threads/watchNote). Reproducing that fully on day one
 * was explicitly descoped in favor of this simpler, uniform shape; richer
 * per-source fields can be layered back in later (see README-DIGESTS.md).
 *
 * Historical documents migrated from the old artifact (see
 * scripts/migrate-seed.ts) keep THEIR original rich shape as-is — they are
 * copied verbatim, not downgraded to this type. So a reader of the
 * `digests` collection in aix-daily-prod should expect older docs to look
 * richer than new ones, and should treat every field below as optional.
 * `version` distinguishes the two: migrated docs copy the old doc's
 * `version` field (1-3), new Gemini-generated docs start at `version: 1`
 * under a `generator: "gemini-v1"` tag (see DigestDoc.generator below).
 */

import type { GeminiUsage } from "../lib/gemini";

export type DigestSource = "hf" | "hn" | "lit" | "people" | "startup" | "home";

/** Theme buckets for `lit` items only — ported from the claude.ai artifact's
 *  THEMES classification so the frontend can reproduce its per-tab theme
 *  filter buttons (semantic/retrieval/eval/narrative/sports/agents/
 *  expertise). Optional and unused by every other source. */
export type LitTheme = "semantic" | "retrieval" | "eval" | "narrative" | "sports" | "agents" | "expertise";

export interface DigestItem {
  title: string;
  title_en?: string;
  url: string;
  summary: string;
  summary_en: string;
  /** free-form: arxiv id, HN item id, company name, person name, etc. */
  ref?: string;
  /** `lit` items only — which of the 7 AIx research-theme buckets this
   *  paper fits best, for the Literature tab's theme filter. */
  theme?: LitTheme;
}

export interface DigestDoc {
  source: DigestSource;
  date: string; // YYYY-MM-DD (JST)
  fetchedAt: string; // ISO 8601 UTC
  generator: "gemini-v1";
  model: string; // e.g. "gemini-3.8-flash"

  overview: string; // Japanese
  overview_en: string;

  keywords: string[]; // Japanese (no weights in v1 — simpler than the old {n,w} shape)
  keywords_en: string[];

  items: DigestItem[];

  /** Honest statement of what was/ wasn't read this run, same spirit as the
   *  old pipeline's statusNote/watchNote/domainNote fields. */
  statusNote: string;
  statusNote_en: string;

  /** Cost tracking, analogous to the old `usage` field but driven by the
   *  Gemini API's own usageMetadata rather than session logs. This is an
   *  ESTIMATE from token counts × pricing.ts's table, not a real GCP billing
   *  figure — see functions/src/digests/README-DIGESTS.md "Cost tracking".
   *  Summed across every Gemini call this run made. */
  usage?: GeminiUsage;

  version: number;
  updatedAt: string; // ISO 8601 UTC
}

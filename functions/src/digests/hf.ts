/**
 * "hf" digest: Hugging Face trending models/datasets/spaces + Daily Papers.
 * Simplified v1 — see types.ts for why this isn't the old rich schema.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchJson } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

interface HfModel {
  id: string;
  likes?: number;
  downloads?: number;
  pipeline_tag?: string;
}
interface HfDataset {
  id: string;
  likes?: number;
  downloads?: number;
}
interface HfSpace {
  id: string;
  likes?: number;
}
interface HfPaper {
  paper?: { id?: string; title?: string; summary?: string; upvotes?: number };
  title?: string;
}

async function fetchHfSnapshot() {
  // The Hub API's `sort` param doesn't accept "trending" (that was never a
  // real value — the SDK's own list-{models,datasets,spaces} types only
  // expose "trendingScore"). /api/models happens to ignore an unrecognized
  // sort value and falls back to its default order, which is why only the
  // datasets endpoint was actually observed returning 400 Bad Request.
  const [models, datasets, spaces, papers] = await Promise.all([
    fetchJson<HfModel[]>("https://huggingface.co/api/models?sort=trendingScore&limit=15"),
    fetchJson<HfDataset[]>("https://huggingface.co/api/datasets?sort=trendingScore&limit=12"),
    fetchJson<HfSpace[]>("https://huggingface.co/api/spaces?sort=trendingScore&limit=12"),
    fetchJson<HfPaper[]>("https://huggingface.co/api/daily_papers").catch(() => []),
  ]);
  return { models, datasets, spaces, papers };
}

export async function buildHfDigest(date: string): Promise<DigestDoc> {
  const snapshot = await fetchHfSnapshot();

  const systemInstruction =
    "You are a research-digest writer for AIx{}, a Musashino University AI " +
    "research lab (production-survivability, semantic-microscope, and " +
    "synthetic-choreography themes). Given raw Hugging Face trending-model, " +
    "dataset, space and daily-papers data, write a concise bilingual (Japanese " +
    "+ English) daily digest. Be factual: only state what the data shows, " +
    "note gaps/uncertainty, and never invent benchmark numbers that aren't in " +
    "the input. Output strictly as the requested JSON shape. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

Raw Hugging Face data (trending, so "today" reflects current snapshot, not necessarily posts made today):
${JSON.stringify(snapshot).slice(0, 60_000)}

Write a JSON object with exactly these keys:
- overview (Japanese, 3-6 sentences on what's notable across models/datasets/spaces/papers)
- overview_en (English translation, not necessarily literal)
- keywords (18-30 Japanese keyword strings, one per concrete model/dataset/space/paper name you can name from the data, not just a handful of broad themes)
- keywords_en (English equivalents, same count and order)
- items: array of up to 12 objects {title, title_en, url, summary, summary_en, ref}
  covering the most notable trending models/datasets/spaces and 2-4 daily papers
- statusNote (Japanese: what you used, what you skipped, any caveats)
- statusNote_en (English equivalent)`;

  const { data: result, usage } = await generateJson<{
    overview: string;
    overview_en: string;
    keywords: string[];
    keywords_en: string[];
    items: DigestItem[];
    statusNote: string;
    statusNote_en: string;
  }>({ systemInstruction, prompt, maxOutputTokens: 4096 });

  const now = new Date().toISOString();
  return {
    source: "hf",
    date,
    fetchedAt: now,
    generator: "gemini-v1",
    model: usage.model,
    ...result,
    usage,
    version: 1,
    updatedAt: now,
  };
}

export const hfDigest = onSchedule(
  {
    schedule: "45 7 * * *", // 07:45 JST daily
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildHfDigest(date);
    await contentDb.collection("digests").doc(digestDocId("hf", date)).set(doc);
  }
);

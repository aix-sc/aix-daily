/**
 * "home" digest: cross-source synthesis for the AIx Daily top page.
 * Reads today's already-written hf/hn/lit/people/startup docs and asks
 * Gemini to find the connecting threads, with explicit links to AIx{}'s
 * own research themes (closest analogue to the old pipeline's `aixNote`).
 * Simplified v1 — see types.ts. Must run AFTER the other 5 (see schedule).
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem, DigestSource } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

const UPSTREAM_SOURCES: DigestSource[] = ["hf", "hn", "lit", "people", "startup"];

async function loadUpstream(date: string) {
  const docs = await Promise.all(
    UPSTREAM_SOURCES.map(async (source) => {
      const snap = await contentDb.collection("digests").doc(digestDocId(source, date)).get();
      return { source, data: snap.exists ? snap.data() : null };
    })
  );
  return docs;
}

export async function buildHomeDigest(date: string): Promise<DigestDoc> {
  const upstream = await loadUpstream(date);
  const missing = upstream.filter((u) => !u.data).map((u) => u.source);

  const systemInstruction =
    "You are writing the cross-source synthesis for AIx Daily, AIx{}'s " +
    "research-group digest (Musashino University). Given today's hf/hn/lit/" +
    "people/startup digests, find 2-4 genuinely connecting threads across " +
    "them (not one summary per source restated) and, where a real connection " +
    "exists, note it against AIx{}'s own research themes: production-" +
    "survivability (LLM-as-judge, multi-dimensional evaluation, RAG cost/" +
    "provenance, human-AI role division), semantic-microscope (semantic " +
    "computing, embedding maintenance, narrative vectorization, translation), " +
    "synthetic-choreography (sports/music/narrative generative-AI " +
    "applications). Do not force a connection that isn't there. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

Today's upstream digests (some may be null if that source hasn't run or failed):
${JSON.stringify(upstream).slice(0, 80_000)}

Write a JSON object with exactly these keys:
- overview (Japanese, 3-6 sentences: the day's connecting threads across sources)
- overview_en
- keywords (18-30 Japanese keywords spanning the connected themes AND the individual named entities within them)
- keywords_en
- items: array of 2-5 objects {title (thread title), title_en, url (best
  representative link from the upstream items), summary (the connecting
  observation, in Japanese), summary_en, ref}
- statusNote (Japanese: list which upstream sources were missing/unavailable
  today, if any)
- statusNote_en`;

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
  const doc: DigestDoc & { missingUpstream?: string[] } = {
    source: "home",
    date,
    fetchedAt: now,
    generator: "gemini-v1",
    model: usage.model,
    ...result,
    usage,
    version: 1,
    updatedAt: now,
  };
  if (missing.length > 0) doc.missingUpstream = missing;
  return doc;
}

export const homeDigest = onSchedule(
  {
    schedule: "30 8 * * *", // 08:30 JST daily — after hf/hn/lit/people/startup
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildHomeDigest(date);
    await contentDb.collection("digests").doc(digestDocId("home", date)).set(doc);
  }
);

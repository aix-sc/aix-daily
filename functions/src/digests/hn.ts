/**
 * "hn" digest: Hacker News top stories, via the official free Firebase HN
 * API (no key needed): https://github.com/HackerNews/API
 * Simplified v1 — see types.ts.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchJson } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

interface HnItem {
  id: number;
  title?: string;
  url?: string;
  score?: number;
  by?: string;
  descendants?: number;
  type?: string;
}

const HN_API = "https://hacker-news.firebaseio.com/v0";

async function fetchTopStories(n = 25): Promise<HnItem[]> {
  const ids = await fetchJson<number[]>(`${HN_API}/topstories.json`);
  const top = ids.slice(0, n);
  const items = await Promise.all(
    top.map((id) => fetchJson<HnItem>(`${HN_API}/item/${id}.json`).catch(() => null))
  );
  return items.filter((i): i is HnItem => !!i && i.type === "story" && !!i.title);
}

export async function buildHnDigest(date: string): Promise<DigestDoc> {
  const stories = await fetchTopStories(25);

  const systemInstruction =
    "You are a research-digest writer for AIx{}, a Musashino University AI " +
    "research lab. Given today's Hacker News top-stories list (titles, URLs, " +
    "scores, comment counts — NOT full article text or comment threads, since " +
    "this simplified crawler doesn't fetch those), write a concise bilingual " +
    "(Japanese + English) digest. Do not invent article content you weren't " +
    "given; summarize from the title/metadata alone and say so. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

Top ${stories.length} HN stories right now (title, url, points, comment count):
${JSON.stringify(
  stories.map((s) => ({
    id: s.id,
    title: s.title,
    url: s.url,
    points: s.score,
    comments: s.descendants,
  }))
).slice(0, 40_000)}

Write a JSON object with exactly these keys:
- overview (Japanese, 3-6 sentences on today's notable threads/themes)
- overview_en
- keywords (18-30 Japanese keywords, covering every distinct named entity/claim in the list above, not just the top few — one keyword per concrete topic, project, or company you can name from the data)
- keywords_en
- items: array of up to 15 objects {title, title_en, url, summary, summary_en, ref}
  (ref = the HN item id as a string). Since article bodies and comments were
  not fetched, summary should be a short, honest gloss based on the title and
  metadata only — do not fabricate article content or discussion details.
- statusNote (Japanese: explicitly note that only titles/metadata were read,
  not article bodies or comment threads)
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
  return {
    source: "hn",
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

export const hnDigest = onSchedule(
  {
    schedule: "1 8 * * *", // 08:01 JST daily
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildHnDigest(date);
    await contentDb.collection("digests").doc(digestDocId("hn", date)).set(doc);
  }
);

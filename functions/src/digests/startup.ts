/**
 * "startup" digest: recent Y Combinator launches.
 * Simplified v1 — see types.ts.
 *
 * YC has no public launches API, so this fetches the HTML launches page and
 * asks Gemini to extract structured data from the stripped-down text. This
 * is the most fragile crawler in the set (HTML structure can change without
 * notice) — if it starts returning empty/garbage, check the page by hand
 * before assuming the Gemini prompt is at fault.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchText } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

const YC_LAUNCHES_URL = "https://www.ycombinator.com/launches";

function stripHtmlNoise(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/\s+/g, " ")
    .slice(0, 80_000);
}

export async function buildStartupDigest(date: string): Promise<DigestDoc> {
  const html = await fetchText(YC_LAUNCHES_URL, { timeoutMs: 20_000 });
  const cleaned = stripHtmlNoise(html);

  const systemInstruction =
    "You are a research-digest writer for AIx{}, a Musashino University AI " +
    "research lab. You are given raw (lightly stripped) HTML/text from Y " +
    "Combinator's public launches page. Extract the startup launches you can " +
    "clearly identify (company name, one-line description, YC batch if " +
    "visible, launch URL if visible) and write a concise bilingual " +
    "(Japanese + English) digest. If the page content doesn't look like a " +
    "launches listing (e.g. layout changed, or you got a login/error page), " +
    "say so plainly in statusNote rather than fabricating launches. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

Page content (stripped HTML, truncated):
${cleaned}

Write a JSON object with exactly these keys:
- overview (Japanese, 2-5 sentences on what kinds of startups launched)
- overview_en
- keywords (0-30 Japanese keywords, one per launch/company/category you can name from the data)
- keywords_en
- items: array of objects {title (company name), title_en, url, summary (one
  line, Japanese), summary_en, ref (YC batch if known, else omit)} for each
  launch you could confidently extract. If you can't confidently extract
  anything, return an empty array rather than guessing.
- statusNote (Japanese: how many launches you found, and any extraction
  uncertainty/caveats)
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
    source: "startup",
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

export const startupDigest = onSchedule(
  {
    schedule: "23 8 * * *", // 08:23 JST daily
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildStartupDigest(date);
    await contentDb.collection("digests").doc(digestDocId("startup", date)).set(doc);
  }
);

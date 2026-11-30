/**
 * "lit" digest: recent arXiv listings filtered/summarized for relevance to
 * AIx{}'s research themes. Simplified v1 — see types.ts.
 *
 * Uses the public arXiv API (no key): http://export.arxiv.org/api/query
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchText } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";

const ARXIV_QUERY =
  "http://export.arxiv.org/api/query?search_query=" +
  encodeURIComponent("cat:cs.AI OR cat:cs.IR OR cat:cs.CL") +
  "&sortBy=submittedDate&sortOrder=descending&max_results=40";

interface ArxivEntry {
  id: string;
  title: string;
  summary: string;
  published: string;
}

function parseArxivAtom(xml: string): ArxivEntry[] {
  const entries: ArxivEntry[] = [];
  const blockRe = /<entry>([\s\S]*?)<\/entry>/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(xml))) {
    const b = m[1];
    const id = (/<id>([\s\S]*?)<\/id>/.exec(b)?.[1] ?? "").trim();
    const title = (/<title>([\s\S]*?)<\/title>/.exec(b)?.[1] ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const summary = (/<summary>([\s\S]*?)<\/summary>/.exec(b)?.[1] ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const published = (/<published>([\s\S]*?)<\/published>/.exec(b)?.[1] ?? "").trim();
    if (id && title) entries.push({ id, title, summary, published });
  }
  return entries;
}

async function buildLitDigest(date: string): Promise<DigestDoc> {
  const xml = await fetchText(ARXIV_QUERY, { timeoutMs: 20_000 });
  const entries = parseArxivAtom(xml);

  // AIx's relevance guide (config/aix.relevanceGuide_en in the old system)
  // should ideally be loaded from Firestore config/aix here and injected
  // into the prompt. Hardcoded short version for v1; see README-DIGESTS.md.
  const aixThemesHint =
    "AIx{} research themes: production-survivability (LLM-as-judge, multi-" +
    "dimensional AI evaluation, RAG cost/provenance, human-AI role division), " +
    "semantic-microscope (semantic computing, embedding maintenance, narrative " +
    "vectorization, translation), synthetic-choreography (sports/music/" +
    "narrative applications of generative AI).";

  const systemInstruction =
    "You are a research-digest writer for AIx{}, a Musashino University AI " +
    "research lab. Given a batch of recent arXiv abstracts, pick the ones " +
    "most relevant to the lab's themes and write a concise bilingual " +
    "(Japanese + English) digest explaining why each is relevant. Do not " +
    "invent connections that aren't plausible from the abstract alone.";

  const prompt = `Today's date (JST): ${date}

${aixThemesHint}

Recent arXiv entries (id, title, abstract, published date):
${JSON.stringify(entries).slice(0, 60_000)}

Write a JSON object with exactly these keys:
- overview (Japanese, 3-6 sentences on the day's most relevant themes)
- overview_en
- keywords (6-15 Japanese keywords)
- keywords_en
- items: array of the 6-10 MOST relevant papers as objects
  {title, title_en, url (the arxiv abstract URL), summary, summary_en, ref (arxiv id)}.
  summary should briefly explain WHY it's relevant to AIx's themes, not just
  restate the abstract.
- statusNote (Japanese: note the search scope — cs.AI/cs.IR/cs.CL, most-recent
  40 — and that only abstracts were read, not full papers)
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
    source: "lit",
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

export const litDigest = onSchedule(
  {
    schedule: "0 9 * * *", // 09:00 JST daily (old pipeline didn't fix this one precisely)
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildLitDigest(date);
    await contentDb.collection("digests").doc(digestDocId("lit", date)).set(doc);
  }
);

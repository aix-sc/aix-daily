/**
 * "lit" digest: recent arXiv preprints filtered/summarized for relevance to
 * AIx{}'s research themes. Simplified v1 — see types.ts.
 *
 * Fetched via the OpenAlex API (https://api.openalex.org/works), not
 * arXiv's own export.arxiv.org endpoint. arXiv's endpoint intermittently
 * 403s requests from cloud-provider IP ranges (Cloud Functions included;
 * see git history for the investigation) — an anti-abuse measure against
 * shared cloud-IP pools, not something fixable from the request side alone.
 * OpenAlex indexes arXiv's own preprints (including same-day submissions)
 * and has no such blocking, so we query OpenAlex and filter to arXiv as
 * the source — same underlying papers, same freshness, no key required.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchJson } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

// OpenAlex source id for arXiv (Cornell University) — see
// https://api.openalex.org/sources?search=arxiv. Pulling from this one
// source mirrors the old export.arxiv.org query's scope (recent arXiv
// preprints) rather than all of OpenAlex's much broader journal corpus.
const ARXIV_SOURCE_ID = "S4306400194";
const OPENALEX_MAILTO = "aix-daily@aix.sc"; // OpenAlex's "polite pool" convention for faster, more reliable service — no account/key needed.

interface OpenAlexWork {
  id: string;
  title: string | null;
  publication_date: string | null;
  abstract_inverted_index?: Record<string, number[]>;
  primary_location?: { landing_page_url?: string | null; pdf_url?: string | null };
}
interface OpenAlexListResponse {
  results: OpenAlexWork[];
}

/** OpenAlex doesn't return a plain-text abstract — it returns a word -> [
 *  positions ] inverted index (to save space / for search indexing). Rebuild
 *  the sentence by placing each word at its listed position(s). */
function reconstructAbstract(idx: Record<string, number[]> | undefined): string {
  if (!idx) return "";
  const slots: string[] = [];
  for (const [word, positions] of Object.entries(idx)) {
    for (const p of positions) slots[p] = word;
  }
  return slots.join(" ").trim();
}

interface ArxivEntry {
  /** The real arxiv.org abstract-page URL when OpenAlex has it, else falls
   *  back to the OpenAlex work URL — Gemini is told which one it's getting
   *  (see the prompt) so it doesn't mislabel an OpenAlex URL as an arxiv id. */
  url: string;
  title: string;
  summary: string;
  published: string;
}

async function fetchRecentArxivViaOpenAlex(days = 5, limit = 40): Promise<ArxivEntry[]> {
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const url =
    "https://api.openalex.org/works?filter=" +
    encodeURIComponent(`primary_location.source.id:${ARXIV_SOURCE_ID},from_publication_date:${from}`) +
    `&sort=publication_date:desc&per-page=${limit}` +
    "&select=" +
    encodeURIComponent("id,title,publication_date,abstract_inverted_index,primary_location") +
    `&mailto=${encodeURIComponent(OPENALEX_MAILTO)}`;
  const data = await fetchJson<OpenAlexListResponse>(url, { timeoutMs: 20_000 });
  return (data.results || [])
    .filter((w) => w.title)
    .map((w) => ({
      url: w.primary_location?.landing_page_url || w.id,
      title: w.title as string,
      summary: reconstructAbstract(w.abstract_inverted_index),
      published: w.publication_date || "",
    }));
}

export async function buildLitDigest(date: string): Promise<DigestDoc> {
  const entries = await fetchRecentArxivViaOpenAlex();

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
    "research lab. Given a batch of recent arXiv preprint abstracts, pick the " +
    "ones most relevant to the lab's themes and write a concise bilingual " +
    "(Japanese + English) digest explaining why each is relevant. Do not " +
    "invent connections that aren't plausible from the abstract alone. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

${aixThemesHint}

Recent arXiv preprint entries (url, title, abstract, published date):
${JSON.stringify(entries).slice(0, 60_000)}

Write a JSON object with exactly these keys:
- overview (Japanese, 3-6 sentences on the day's most relevant themes)
- overview_en
- keywords (18-30 Japanese keywords, covering as many of the day's papers/topics by name as you reasonably can, not just the top few)
- keywords_en
- items: array of the 6-10 MOST relevant papers as objects
  {title, title_en, url (copy the entry's own "url" field verbatim), summary,
  summary_en, ref (the arxiv id if the url contains one, e.g. "2301.00001",
  else the title), theme (exactly one of: "semantic", "retrieval", "eval",
  "narrative", "sports", "agents", "expertise" — whichever single bucket
  fits the paper best: semantic = semantic computing/knowledge bases,
  retrieval = search/RAG/embeddings, eval = LLM evaluation, narrative =
  narrative/creative AI, sports = sports/endurance, agents = agents/spec-
  driven software, expertise = computing expert judgment)}.
  summary should briefly explain WHY it's relevant to AIx's themes, not just
  restate the abstract.
- statusNote (Japanese: note the search scope — recent arXiv preprints via
  OpenAlex, most-recent ${entries.length} — and that only abstracts were
  read, not full papers)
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

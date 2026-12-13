/**
 * "people" digest: new posts from a watched list of AI researchers/writers.
 * Simplified v1 — see types.ts.
 *
 * Reads the watchlist from contentDb `config/people` (migrate this from the
 * old artifact's config/people doc — see scripts/migrate-seed.ts — but note
 * the old doc's `links` are profile URLs (blog/x/github), not necessarily
 * feed URLs. This v1 crawler needs an explicit `feedUrl` per person; add
 * those by hand for whichever people you want covered on day one. Anyone
 * without a feedUrl is simply skipped (noted in statusNote), not an error.
 *
 * Expected config/people shape for this crawler:
 *   { people: [ { name: string, feedUrl: string } ] }
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { fetchText, parseFeedItems, fetchAllSettled } from "../lib/http";
import { generateJson, GEMINI_API_KEY, DEFAULT_MODEL } from "../lib/gemini";
import { contentDb, digestDocId, todayJst } from "../lib/contentDb";
import type { DigestDoc, DigestItem } from "./types";
import { OVERVIEW_STYLE_GUIDE } from "./writingStyle";

interface PersonConfig {
  name: string;
  feedUrl: string;
}

async function loadWatchlist(): Promise<PersonConfig[]> {
  const snap = await contentDb.collection("config").doc("people").get();
  const data = snap.data() as { people?: PersonConfig[] } | undefined;
  return (data?.people ?? []).filter((p) => !!p.feedUrl);
}

async function loadLastSeen(): Promise<Record<string, string>> {
  const snap = await contentDb.collection("config").doc("people_state").get();
  return (snap.data() as Record<string, string> | undefined) ?? {};
}

export async function buildPeopleDigest(date: string): Promise<DigestDoc> {
  const watchlist = await loadWatchlist();
  const lastSeen = await loadLastSeen();

  const feedResults = await fetchAllSettled(
    watchlist.map((p) => p.feedUrl),
    (url) => fetchText(url, { timeoutMs: 12_000 }),
    4
  );

  const newLastSeen: Record<string, string> = { ...lastSeen };
  const newItemsByPerson: Array<{ name: string; items: { title: string; link: string; date: string | null }[] }> = [];
  const skipped: string[] = [];

  watchlist.forEach((person, idx) => {
    const res = feedResults[idx];
    if (!res.value) {
      skipped.push(`${person.name} (${res.error ?? "fetch failed"})`);
      return;
    }
    const items = parseFeedItems(res.value, 10);
    const cutoff = lastSeen[person.name] ? new Date(lastSeen[person.name]).getTime() : 0;
    const fresh = items.filter((i) => {
      const t = i.date ? new Date(i.date).getTime() : NaN;
      return !Number.isNaN(t) ? t > cutoff : true; // no date -> treat as unseen, dedupe is best-effort
    });
    if (fresh.length > 0) {
      newItemsByPerson.push({ name: person.name, items: fresh });
      const newest = fresh.reduce(
        (max, i) => (i.date && new Date(i.date).getTime() > max ? new Date(i.date).getTime() : max),
        cutoff
      );
      newLastSeen[person.name] = new Date(newest).toISOString();
    }
  });

  const systemInstruction =
    "You are a research-digest writer for AIx{}, a Musashino University AI " +
    "research lab. Given new posts from a watched list of AI researchers " +
    "and writers, write a concise bilingual (Japanese + English) digest. " +
    "If nothing new was posted, say so plainly rather than padding the output. " + OVERVIEW_STYLE_GUIDE;

  const prompt = `Today's date (JST): ${date}

New posts since each person's last-seen cursor:
${JSON.stringify(newItemsByPerson).slice(0, 50_000)}

Feeds that could not be read this run: ${JSON.stringify(skipped)}

Write a JSON object with exactly these keys:
- overview (Japanese; if newItemsByPerson is empty, say the watch window was quiet)
- overview_en
- keywords (0-30 Japanese keywords, covering as many of today's new posts/topics by name as you reasonably can; empty array if nothing new)
- keywords_en
- items: array of objects {title, title_en, url, summary, summary_en, ref (person name)}
  for each new post, one per item (summary from title alone is fine; don't fabricate content)
- statusNote (Japanese: list which feeds failed/were skipped and why)
- statusNote_en`;

  const { data: result, usage } = await generateJson<{
    overview: string;
    overview_en: string;
    keywords: string[];
    keywords_en: string[];
    items: DigestItem[];
    statusNote: string;
    statusNote_en: string;
  }>({ systemInstruction, prompt, maxOutputTokens: 3072 });

  await contentDb.collection("config").doc("people_state").set(newLastSeen, { merge: true });

  const now = new Date().toISOString();
  return {
    source: "people",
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

export const peopleDigest = onSchedule(
  {
    schedule: "7 8 * * *", // 08:07 JST daily
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    secrets: [GEMINI_API_KEY],
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    const date = todayJst();
    const doc = await buildPeopleDigest(date);
    await contentDb.collection("digests").doc(digestDocId("people", date)).set(doc);
  }
);

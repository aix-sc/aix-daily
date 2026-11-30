/**
 * Minimal, dependency-light HTTP helpers for the digest crawlers.
 * Cloud Functions v2 (Node 20+) has global `fetch`, so no axios/node-fetch
 * dependency is needed.
 */

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_UA =
  "AIxDailyBot/1.0 (+https://daily.aix.sc; research digest crawler)";

function withTimeout(ms: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, cancel: () => clearTimeout(t) };
}

export async function fetchJson<T = unknown>(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {}
): Promise<T> {
  const { signal, cancel } = withTimeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal,
      headers: { "User-Agent": DEFAULT_UA, Accept: "application/json", ...opts.headers },
    });
    if (!res.ok) {
      throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
  } finally {
    cancel();
  }
}

export async function fetchText(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {}
): Promise<string> {
  const { signal, cancel } = withTimeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal,
      headers: { "User-Agent": DEFAULT_UA, ...opts.headers },
    });
    if (!res.ok) {
      throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
    }
    return await res.text();
  } finally {
    cancel();
  }
}

/**
 * Fetch a batch of URLs with bounded concurrency, swallowing individual
 * failures (returns null for those) so one dead feed doesn't kill a whole
 * run. Keep concurrency modest — this runs inside a single Cloud Function
 * invocation sharing the instance's outbound connection limits.
 */
export async function fetchAllSettled<T>(
  urls: string[],
  fn: (url: string) => Promise<T>,
  concurrency = 4
): Promise<Array<{ url: string; value: T | null; error?: string }>> {
  const results: Array<{ url: string; value: T | null; error?: string }> = [];
  let i = 0;
  async function worker() {
    while (i < urls.length) {
      const idx = i++;
      const url = urls[idx];
      try {
        results[idx] = { url, value: await fn(url) };
      } catch (err) {
        results[idx] = { url, value: null, error: (err as Error).message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}

/**
 * Very small RSS/Atom item extractor — good enough for the simplified v1
 * "people" crawler reading blog/substack feeds. Not a full parser: grabs
 * <item>/<entry> blocks and pulls title/link/pubDate/updated with regex.
 * If a feed turns out too irregular, prefer swapping in the `rss-parser`
 * npm package instead of hardening this by hand.
 */
export interface FeedItem {
  title: string;
  link: string;
  date: string | null; // ISO-ish string as found in the feed, unparsed
}

export function parseFeedItems(xml: string, maxItems = 10): FeedItem[] {
  const items: FeedItem[] = [];
  const blockRe = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(xml)) && items.length < maxItems) {
    const block = m[2];
    const title = firstMatch(block, /<title\b[^>]*>([\s\S]*?)<\/title>/i);
    let link = firstMatch(block, /<link\b[^>]*href="([^"]+)"/i);
    if (!link) link = firstMatch(block, /<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const date =
      firstMatch(block, /<pubDate>([\s\S]*?)<\/pubDate>/i) ??
      firstMatch(block, /<published>([\s\S]*?)<\/published>/i) ??
      firstMatch(block, /<updated>([\s\S]*?)<\/updated>/i);
    if (title && link) {
      items.push({ title: decodeEntities(title.trim()), link: link.trim(), date });
    }
  }
  return items;
}

function firstMatch(s: string, re: RegExp): string | null {
  const m = re.exec(s);
  return m ? m[1] : null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

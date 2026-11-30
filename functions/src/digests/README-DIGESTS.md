# AIx Daily crawler/digest functions (v1, simplified)

## What this is

Six scheduled Cloud Functions (prod-only, per the project's shared-content-DB
architecture), each writing one document per day to `digests/{source}_{date}`
in the `content` Firestore database:

| function | source | schedule (JST) | reads |
|---|---|---|---|
| `hfDigest` | `hf` | 07:45 | Hugging Face public API (trending models/datasets/spaces + daily papers) |
| `hnDigest` | `hn` | 08:01 | Hacker News official Firebase API (top stories, titles/metadata only) |
| `litDigest` | `lit` | 09:00 | arXiv API (cs.AI/cs.IR/cs.CL, most recent 40) |
| `peopleDigest` | `people` | 08:07 | RSS/Atom feeds from a Firestore-configured watchlist |
| `startupDigest` | `startup` | 08:23 | YC launches page (HTML scrape — fragile, see startup.ts) |
| `homeDigest` | `home` | 08:30 | synthesizes the five docs above for the same date |

All six use Gemini (`@google/genai`, model `gemini-3.8-flash` by default) to
turn raw fetched data into a bilingual (JA/EN) summary. See `types.ts` for the
exact output shape.

## This is a deliberate simplification — read this before extending it

The **old** claude.ai-artifact pipeline for `hn`/`lit`/`people`/`startup`/
`home` was not a deterministic crawler: it was Claude Opus doing 10-30+
WebFetch calls per run per source — reading multiple full articles and
comment threads, cross-referencing against the previous day's digest to
dedupe, scoring "people" candidates, writing editorial `threads`/`why`
sections that explicitly tie a finding back to AIx{}'s own research topics,
and noting in detail what it tried and couldn't read. That is a genuinely
agentic research task, not a fetch-and-summarize job.

Rebuilding that exactly as Cloud Functions + Gemini tool-calling from a
standing start was explicitly descoped for v1 (the user chose "start all six
sources simplified, then strengthen the highest-priority ones" over a
from-scratch full agentic rebuild). What you have here instead:

- **hf**: closest to the old quality bar, because the inputs (HF's own APIs)
  are already structured data — Gemini's job is mostly to prioritize and
  phrase, which is what it's good at.
- **hn**: only reads story titles/metadata, NOT article bodies or comment
  threads. The old `hn` digest's best material (the `threads` sections, the
  `discussion` summaries, the `people` call-outs) came from reading comment
  pages — this version explicitly does not, and says so in `statusNote`.
- **lit**: reads real abstracts (good), but the relevance scoring is a
  hardcoded one-paragraph hint rather than the full `config/aix` relevance
  guide + venue list the old pipeline used. Worth wiring up properly (see
  below) before trusting its picks.
- **people**: needs an explicit `feedUrl` per watched person in
  `config/people` — the migrated config only has profile links (blog/X/
  GitHub URLs), not feed URLs. Until someone adds `feedUrl`s, this digest
  will be empty every day, which is correct-but-unhelpful; it's not a bug.
- **startup**: the shakiest of the six — no public API, so it's an HTML
  scrape of a page Y Combinator can restyle at any time. Treat empty/odd
  output as "check the page by hand" before assuming the prompt is wrong.
- **home**: only as good as the five digests it synthesizes, and currently
  can't reproduce the old `aixNote`'s depth (it only has the simplified
  `overview`/`items` from each source to work from, not full article
  context).

## Natural next steps, roughly in priority order

1. Load `config/aix`'s real `relevanceGuide_en` into `lit.ts`'s prompt instead
   of the hardcoded hint (the migration brings the real doc into
   `config/aix` — just read it at the top of `buildLitDigest`).
2. Add `feedUrl` to each entry in `config/people` so `peopleDigest` actually
   produces output.
3. For `hn`, consider fetching each top story's HN comments via
   `{HN_API}/item/{id}.json` (`kids` array) for the top 5-8 stories only
   (to bound cost) and feeding a few top comments into the prompt — this
   recovers a good chunk of the old pipeline's value without the full
   multi-site-read cost.
4. For `startup`, consider whether a stable upstream exists (YC's RSS, if
   one appears) before continuing to invest in HTML-scrape robustness.

## Dependencies to add

`functions/package.json`:
```json
"dependencies": {
  "@google/genai": "^1.0.0"
}
```
(No other new runtime deps — `fetchJson`/`fetchText` use Node's built-in
global `fetch`, available in the Cloud Functions Node 20 runtime.)

## Secret

Same `GEMINI_API_KEY` secret already referenced by the existing
`generateTrendStory` stub. Once a real key is issued (Google AI Studio:
https://aistudio.google.com/apikey), set it with:

```
firebase use prod
firebase functions:secrets:set GEMINI_API_KEY
```

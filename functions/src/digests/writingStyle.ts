/**
 * Shared writing-style guidance, appended to every digest builder's
 * systemInstruction, so the "overview" field (what the home tab's
 * per-source cards show) reads like a dense, specific briefing instead of
 * a template with the nouns swapped in. This is purely about HOW to write
 * from whatever data each builder already has — see README-DIGESTS.md for
 * the separate, acknowledged gap in HOW MUCH data each builder fetches
 * (title/metadata-only for hn, no full article/comment text, etc.), which
 * this file does not attempt to close.
 */
export const OVERVIEW_STYLE_GUIDE =
  "Style rules for the overview/overview_en fields, which must be followed " +
  "strictly: (1) Never open with a throat-clearing lead-in that names the " +
  "day or the source itself — no \"本日の〜では\", \"今回の動向では\", " +
  "\"今日のHacker Newsでは\", \"Today's Hacker News roundup...\" or similar. " +
  "Start directly with the single most notable item or observation. " +
  "(2) Name the actual model/paper/project/company/person and the actual " +
  "claim or event — never retreat to a category label like \"学術倫理と" +
  "サイバーセキュリティに関する話題\" or \"various AI safety topics\"; if " +
  "several items share a category, describe the single most concrete one " +
  "specifically, then name the others in one clause. (3) Cite the concrete " +
  "numbers you were given (points, upvotes, comment counts, stars, likes, " +
  "downloads, batch size) inline where they carry weight — \"1,633 points " +
  "and 900件超のコメント\", not \"話題のポスト\". (4) Group into 2-4 " +
  "genuinely distinct threads rather than one sentence per item, ordered by " +
  "salience. (5) Use filler phrases like \"注目を集めています\" / \"話題と" +
  "なっています\" / \"draws attention\" / \"is generating buzz\" at most " +
  "once in the whole overview, and only alongside the specific reason why. " +
  "(6) If you're working from titles/metadata alone rather than full " +
  "article text, say so once, briefly, in statusNote — not as a hedge " +
  "repeated through the overview. (7) Write 3-6 dense sentences that could " +
  "only describe THIS day's content, not sentences that would still read " +
  "fine with the nouns swapped out.";

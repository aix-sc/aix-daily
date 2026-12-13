/**
 * Manual, admin-only backfill for a single digest source/date. The six
 * scheduled functions (hf/hn/lit/people/startup/home) always write
 * todayJst() — there is no way to regenerate a past day through them. This
 * callable exists for that one operation: "I noticed {source} is missing
 * or wrong for {date}; rebuild just that document."
 *
 * PROD-ONLY, same as the rest of digests/ (shared content Firestore lives
 * only in aix-daily-prod): `firebase use prod && firebase deploy --only
 * functions:backfillDigest`.
 *
 * Admin-gated the same way firestore.rules' isAdmin() is: email must be
 * y@aix.sc. This calls Gemini (cost) and overwrites the existing doc for
 * that source/date (destructive to whatever was there before), so it is
 * deliberately not exposed to any other caller.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { contentDb, digestDocId } from "../lib/contentDb";
import { GEMINI_API_KEY } from "../lib/gemini";
import { buildHfDigest } from "./hf";
import { buildHnDigest } from "./hn";
import { buildLitDigest } from "./lit";
import { buildPeopleDigest } from "./people";
import { buildStartupDigest } from "./startup";
import { buildHomeDigest } from "./home";

const BUILDERS: Record<string, (date: string) => Promise<unknown>> = {
  hf: buildHfDigest,
  hn: buildHnDigest,
  lit: buildLitDigest,
  people: buildPeopleDigest,
  startup: buildStartupDigest,
  home: buildHomeDigest,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const backfillDigest = onCall(
  {
    region: "asia-northeast1",
    maxInstances: 2,
    timeoutSeconds: 300,
    memory: "512MiB",
    concurrency: 1,
    secrets: [GEMINI_API_KEY],
  },
  async (request) => {
    if (request.auth?.token?.email !== "y@aix.sc") {
      throw new HttpsError("permission-denied", "ADMIN_ONLY");
    }
    const source = String(request.data?.source ?? "");
    const date = String(request.data?.date ?? "");
    const build = BUILDERS[source];
    if (!build) {
      throw new HttpsError(
        "invalid-argument",
        `source must be one of: ${Object.keys(BUILDERS).join(", ")}`,
      );
    }
    if (!DATE_RE.test(date)) {
      throw new HttpsError("invalid-argument", "date must be YYYY-MM-DD");
    }
    const doc = await build(date);
    await contentDb.collection("digests").doc(digestDocId(source, date)).set(doc as object);
    return { ok: true, source, date };
  },
);

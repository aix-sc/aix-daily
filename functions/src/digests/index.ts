/**
 * Barrel export for the digest/crawler Cloud Functions. Import this from
 * functions/src/index.ts, e.g.:
 *
 *   export * from "./digests";
 *
 * All six are prod-only by design (per the project's architecture: one
 * shared content Firestore + crawler functions live only in aix-daily-prod,
 * never in -dev) — deploy this file only when targeting the prod project:
 *   firebase use prod && firebase deploy --only functions
 */
export { hfDigest, buildHfDigest } from "./hf";
export { hnDigest, buildHnDigest } from "./hn";
export { litDigest, buildLitDigest } from "./lit";
export { peopleDigest, buildPeopleDigest } from "./people";
export { startupDigest, buildStartupDigest } from "./startup";
export { homeDigest, buildHomeDigest } from "./home";
export { backfillDigest } from "./backfill";

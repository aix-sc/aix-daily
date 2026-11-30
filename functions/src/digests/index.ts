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
export { hfDigest } from "./hf";
export { hnDigest } from "./hn";
export { litDigest } from "./lit";
export { peopleDigest } from "./people";
export { startupDigest } from "./startup";
export { homeDigest } from "./home";

import { initializeApp } from 'firebase-admin/app'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { beforeUserCreated, HttpsError as AuthHttpsError } from 'firebase-functions/v2/identity'

initializeApp()

// NOTE (cloud-cost-safety): every function below declares maxInstances /
// timeoutSeconds explicitly. None of these call out to this project's own
// hosting origin, so there is no self-invocation path. Adjust maxInstances
// upward only if real usage needs it — see /root/.claude/skills/.../cloud-cost-safety.
//
// NOTE (architecture, 2026-11-28): dev and prod are separate Firebase
// projects, but the crawled/aggregated CONTENT database is shared — this
// functions/ codebase is deployed to BOTH projects (phoneOnlySignUp needs
// to run in each), but the eventual scheduled crawler functions
// (ported from the existing claude.ai-side AIx Daily pipeline — Hacker
// News, Literature, People, Startups, Map, Venue, etc.) must be deployed to
// aix-daily-prod ONLY (`firebase use prod && firebase deploy --only
// functions:<crawlerFnName>`), never to dev, so crawling never runs twice
// against the same external sources. When those functions are added here,
// mark each one clearly with a comment to that effect.

/**
 * Blocking function (Identity Platform `beforeUserCreated`): every NEW
 * Firebase account must be created by phone-number verification. Signing
 * in with Google or an email link never CREATES a brand-new account —
 * only an existing (phone-created) account may *link* those providers
 * during onboarding (see packages/web/src/composables/useAuth.ts). This
 * keeps "who is this person" anchored to a verified phone number, with
 * email/Google as additional sign-in methods layered on afterward.
 */
export const phoneOnlySignUp = beforeUserCreated(
  { maxInstances: 3, timeoutSeconds: 10 },
  (event) => {
    const providerId = event.data?.providerData?.[0]?.providerId
    if (providerId !== 'phone') {
      throw new AuthHttpsError('permission-denied', 'PHONE_SIGNUP_REQUIRED')
    }
  },
)

/**
 * Placeholder for the Gemini-backed features (Trend narrative generation,
 * etc.) planned for a follow-up pass. PROD-ONLY once implemented (it reads
 * the shared content database). Kept here as a stub so the project
 * structure and cost-safety defaults (maxInstances, timeout) are in place
 * before the real prompt/response logic is written.
 */
export const generateTrendStory = onCall(
  { maxInstances: 5, timeoutSeconds: 60, concurrency: 1, secrets: ['GEMINI_API_KEY'] },
  async () => {
    throw new HttpsError('unimplemented', 'Trend story generation is not implemented yet.')
  },
)

// Scheduled crawler/digest Cloud Functions (hf/hn/lit/people/startup/home).
// PROD-ONLY: deploy with `firebase use prod && firebase deploy --only functions`.
// See functions/src/digests/README-DIGESTS.md for what each one does and
// the known v1 simplifications vs. the old claude.ai pipeline.
export * from './digests'

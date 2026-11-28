import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'

initializeApp()
const db = getFirestore()

const ADMIN_EMAIL = 'y@aix.sc'

// NOTE (cloud-cost-safety): every function below declares maxInstances /
// timeoutSeconds explicitly. None of these call out to this project's own
// hosting origin, so there is no self-invocation path. Adjust maxInstances
// upward only if real usage needs it — see /root/.claude/skills/.../cloud-cost-safety.

/**
 * Callable: admin-only. Grants or revokes private-feature access for an
 * email address. This is the server-side counterpart to the Admin screen —
 * keeping it in a Cloud Function (rather than trusting client-side writes
 * alone) means the "only y@aix.sc can grant access" rule is enforced even if
 * someone bypasses the Firestore rules check in a future client build.
 */
export const setAllowlistEntry = onCall(
  { maxInstances: 3, timeoutSeconds: 15, concurrency: 1 },
  async (request) => {
    const callerEmail = request.auth?.token?.email
    if (callerEmail !== ADMIN_EMAIL) {
      throw new HttpsError('permission-denied', 'Only the admin can manage the allowlist.')
    }

    const email = String(request.data?.email ?? '').trim().toLowerCase()
    const grant = Boolean(request.data?.grant ?? true)
    if (!email) {
      throw new HttpsError('invalid-argument', 'email is required.')
    }

    const ref = db.collection('config').doc('allowlist').collection('emails').doc(email)
    if (grant) {
      await ref.set({ grantedBy: callerEmail, grantedAt: new Date() })
    } else {
      await ref.delete()
    }

    return { ok: true, email, granted: grant }
  },
)

/**
 * Placeholder for the Gemini-backed features (Trend narrative generation,
 * etc.) planned for a follow-up pass. Kept here as a stub so the project
 * structure and cost-safety defaults (maxInstances, timeout) are in place
 * before the real prompt/response logic is written.
 */
export const generateTrendStory = onCall(
  { maxInstances: 5, timeoutSeconds: 60, concurrency: 1, secrets: ['GEMINI_API_KEY'] },
  async () => {
    throw new HttpsError('unimplemented', 'Trend story generation is not implemented yet.')
  },
)

/**
 * Example of a Firestore trigger done safely: it never writes back into the
 * collection it watches, so there is no self-trigger loop.
 */
export const onAllowlistChange = onDocumentWritten(
  { document: 'config/allowlist/emails/{email}', maxInstances: 3, timeoutSeconds: 30 },
  async (event) => {
    const email = event.params.email
    const existedBefore = event.data?.before.exists
    const existsAfter = event.data?.after.exists
    // Hook point for e.g. sending a notification email when access is
    // granted/revoked — intentionally left as a no-op for v1.
    void email
    void existedBefore
    void existsAfter
  },
)

/**
 * Access to the shared content Firestore.
 *
 * Per the project's actual architecture (packages/web/src/firebase.ts,
 * firestore.rules): there is no separately-named "content" database — the
 * web app's `contentDb` is just the DEFAULT Firestore database of the
 * aix-daily-prod project, reached through a second Firebase app config
 * pointed at that project. Since these crawler functions are deployed to
 * aix-daily-prod only (see README-DIGESTS.md), the plain default-database
 * client here — the same one functions/src/index.ts already uses via
 * `getFirestore()` — already IS that shared content database. No special
 * database id needed.
 */
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

if (getApps().length === 0) {
  initializeApp();
}

export const contentDb = getFirestore();

export function digestDocId(source: string, date: string): string {
  return `${source}_${date}`;
}

/** Today's date in JST, as YYYY-MM-DD (matches the old pipeline's convention). */
export function todayJst(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

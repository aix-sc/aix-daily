import { ref, onMounted, onUnmounted, computed } from 'vue'
import { doc, getDoc, onSnapshot, setDoc, updateDoc, arrayUnion, arrayRemove, serverTimestamp } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { watchAuth, db, auth } from '@/firebase'

const ADMIN_EMAIL = 'y@aix.sc'
const ATTRIBUTE_KEYS = ['hs', 'univ', 'grad', 'pro', 'researcher', 'other'] as const
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number]

/** The onboarding/profile doc at users/{uid}. `approved` is admin-only to set (see firestore.rules) — never write it from the client beyond its initial `false`. */
export interface Profile {
  attribute: AttributeKey
  affiliation: string
  dob: string // YYYY-MM-DD
  howHeard: string
  email: string
  emailVia: 'google' | 'link' | ''
  isMinor: boolean
  approved: boolean
  /** AIx-internal-content visibility — admin-only to set (see
   *  firestore.rules and Admin.vue). Distinct from `approved`: `approved`
   *  is "may use the beta at all", this is "may see AIx's own editorial
   *  notes/targets on reference data (e.g. the Venue tab)". */
  aixMember?: boolean
  /** The venue ids (Venue.id in useVenuesGrantsMap.ts) this user has
   *  personally starred — their own list, never written by anyone else. */
  starredVenueIds?: string[]
  /** Per-user saves of digest items (HN/Hugging Face/etc. articles) —
   *  separate from starredVenueIds because an article has no stable id of
   *  its own; its url stands in for one. See toggleItemMark(). */
  starredItems?: StarredItem[]
  onboardedAt?: unknown
}

/** One digest-item (or other non-venue) entry a user has saved. `kind`
 *  tracks both marks a person can set on an item — 'star' (a personal
 *  save) and 'target' (something to actively follow up on) — as one
 *  field so an item can carry either or both without two parallel lists. */
export interface StarredItem {
  /** The item's url — the only stable id a digest item has. */
  id: string
  /** DigestSource key ('hn' | 'hf' | ...), kept loose here so this file
   *  doesn't need to import DigestSource from useDigests.ts. */
  source: string
  kind: 'star' | 'target' | 'both'
  title: string
  title_en?: string
  url: string
  savedAt?: string
}

const user = ref<User | null>(null)
const profile = ref<Profile | null>(null)
const loading = ref(true)

let unsubAuth: (() => void) | null = null
let unsubProfile: (() => void) | null = null
let listenerCount = 0

function watchProfile(uid: string | null) {
  unsubProfile?.()
  unsubProfile = null
  profile.value = null
  if (!uid) return
  unsubProfile = onSnapshot(doc(db, 'users', uid), (snap) => {
    profile.value = snap.exists() ? (snap.data() as Profile) : null
  })
}

export function useAuth() {
  onMounted(() => {
    listenerCount += 1
    if (listenerCount === 1) {
      unsubAuth = watchAuth((u) => {
        user.value = u
        watchProfile(u?.uid ?? null)
        loading.value = false
      })
    }
  })

  onUnmounted(() => {
    listenerCount -= 1
    if (listenerCount === 0) {
      unsubAuth?.()
      unsubAuth = null
      unsubProfile?.()
      unsubProfile = null
    }
  })

  const isAdmin = computed(() => user.value?.email === ADMIN_EMAIL)
  /** Onboarding is done once the profile doc exists (it's written as one atomic step — see completeOnboarding). */
  const onboarded = computed(() => !!profile.value)
  /** Private/beta-feature access: granted only by the admin, after onboarding. */
  const isPrivileged = computed(() => profile.value?.approved === true)
  /** May see AIx's internal editorial notes/targets (e.g. on the Venue
   *  tab) — the admin always counts as one, even without the flag set. */
  const isAixMember = computed(() => isAdmin.value || profile.value?.aixMember === true)

  return { user, profile, isAdmin, onboarded, isPrivileged, isAixMember, loading }
}

/** Toggle one venue id in/out of the signed-in user's own star list. A
 *  no-op if nobody's signed in. Writes only this one field (via
 *  updateDoc + arrayUnion/Remove), so it can't collide with — or need to
 *  re-satisfy the shape checks on — the rest of the profile document. */
export async function toggleStarredVenue(venueId: string, starred: boolean) {
  const uid = auth.currentUser?.uid
  if (!uid) return
  await updateDoc(doc(db, 'users', uid), {
    starredVenueIds: starred ? arrayUnion(venueId) : arrayRemove(venueId),
  })
}

/** Toggle one mark ('star' or 'target') on one non-venue item (a digest
 *  article). Merges with whatever the item's other mark already is, so
 *  clicking 'target' on an already-starred item makes it 'both', and
 *  clearing an item's only remaining mark removes it from the list
 *  entirely. This is a read-modify-write on the whole array (Firestore
 *  has no partial-update op for one object inside an array), so it reads
 *  the live `profile` the caller already has rather than re-fetching. */
export async function toggleItemMark(
  entry: { id: string; source: string; title: string; title_en?: string; url: string },
  mark: 'star' | 'target',
) {
  const uid = auth.currentUser?.uid
  if (!uid) return
  const current = profile.value?.starredItems ?? []
  const existing = current.find((x) => x.id === entry.id)
  const hasStar = existing?.kind === 'star' || existing?.kind === 'both'
  const hasTarget = existing?.kind === 'target' || existing?.kind === 'both'
  const nextStar = mark === 'star' ? !hasStar : hasStar
  const nextTarget = mark === 'target' ? !hasTarget : hasTarget
  const next = current.filter((x) => x.id !== entry.id)
  if (nextStar || nextTarget) {
    next.push({
      ...entry,
      kind: nextStar && nextTarget ? 'both' : nextStar ? 'star' : 'target',
      savedAt: new Date().toISOString(),
    })
  }
  await updateDoc(doc(db, 'users', uid), { starredItems: next })
}

/** One-shot read, for places that need the profile without a live subscription (e.g. a router guard). */
export async function fetchProfileOnce(uid: string): Promise<Profile | null> {
  const snap = await getDoc(doc(db, 'users', uid))
  return snap.exists() ? (snap.data() as Profile) : null
}

/** Finish onboarding: writes the profile doc once, with `approved: false` (only an admin can ever flip it — see firestore.rules). */
export async function completeOnboarding(input: {
  attribute: AttributeKey
  affiliation: string
  dob: string
  howHeard: string
  email: string
  emailVia: 'google' | 'link'
}) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('not signed in')
  const isMinor = computeIsMinor(input.dob)
  const data: Profile = { ...input, isMinor, approved: false, onboardedAt: serverTimestamp() }
  await setDoc(doc(db, 'users', uid), data)
}

const MINOR_AGE_THRESHOLD = 18 // Japan's Civil Code (revised 2022-04-01) sets the age of majority at 18.

function computeIsMinor(dob: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob)
  if (!m) return false
  const birth = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(birth.getTime())) return false
  const now = new Date()
  let age = now.getUTCFullYear() - birth.getUTCFullYear()
  const beforeBirthday =
    now.getUTCMonth() < birth.getUTCMonth() ||
    (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())
  if (beforeBirthday) age -= 1
  return age < MINOR_AGE_THRESHOLD
}

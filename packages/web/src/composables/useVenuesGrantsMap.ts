import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { contentDb, db } from '@/firebase'

// The "Venue" / "Grant" / "Map" tabs of the original AIx Daily Radar
// artifact. Unlike the per-day crawled digests (see useDigests.ts), these
// are NOT date-keyed: Venue/Grant are manually-curated reference docs
// (config/venues, config/grants) and Map draws on a geocoded-mentions
// collection ("geo") that a future daily task fills in. Every field is
// optional, and every fetch here tolerates a missing doc/collection —
// until that data exists, the page shows the same "not yet connected"
// message the original artifact used for an unconnected source.

export interface DateEntry {
  date?: string
  label?: string
  label_en?: string
  verified?: boolean
  url?: string
}

export interface Venue {
  /** Stable key (the spreadsheet row id this was imported from, or a slug)
   *  — used to join against VenuesInternalDoc and per-user stars. Every
   *  venue imported going forward should carry one; older/incomplete
   *  entries may not. */
  id?: string
  name?: string
  name_en?: string
  short?: string
  type?: 'conference' | 'journal'
  url?: string
  edition?: string
  edition_en?: string
  location?: string
  scope?: string
  scope_en?: string
  /** @deprecated AIx-relation text used to live here, publicly. New
   *  imports put that in VenuesInternalDoc (config/venues_internal)
   *  instead, gated to admin/AIx members — see VenueInternal.note. */
  fit?: string
  fit_en?: string
  topics?: string
  topics_en?: string
  difficulty?: { level?: string; level_en?: string; basis?: string; basis_en?: string }
  fees?: {
    apc?: { amount?: string; url?: string }
    registration?: { label?: string; label_en?: string; amount?: string; url?: string }[]
  }
  dates?: DateEntry[]
  checkedAt?: string
  // ---- fields added for the spreadsheet import (2026-12-01) ----
  description?: string
  journals?: string
  /** Freeform submission-deadline text exactly as the source states it
   *  (often more than one round, or a long caveat) — never reduced to a
   *  single guessed date. submissionDate below is only filled when a
   *  clean YYYY-MM-DD could be read out of it mechanically. */
  submissionNote?: string
  submissionDate?: string
  eventNote?: string
  eventDate?: string
  scopus?: string
  sjr?: string
  impactFactor?: string
  core?: string
  h5index?: string
  metricsSource?: string
}

export interface VenuesDoc {
  venues?: Venue[]
  about?: string
  about_en?: string
  updatedAt?: string
}

/** AIx-internal editorial content about a venue: whether it's one of
 *  AIx's own submission targets, and the judgment/assignment notes behind
 *  that — who's planning to submit, why it is or isn't a fit. Lives in a
 *  SEPARATE doc (config/venues_internal) from the public VenuesDoc, under
 *  Firestore rules that only the admin or a flagged "AIx member" can read
 *  (see firestore.rules — isAixMember()). Keyed by Venue.id. */
export interface VenueInternal {
  /** AIx's own submission target for this cycle — set by the admin only
   *  (see Home.vue's target-toggle button, isAdmin-gated). */
  target?: boolean
  note?: string
  note_en?: string
  /** Who's (planning on) submitting — names, kept internal since this is
   *  personal assignment info, not public venue reference data. */
  submitters?: string
}

/** doc data is a flat map keyed by Venue.id, e.g. {"4": {...}, "8": {...}}. */
export type VenuesInternalDoc = Record<string, VenueInternal>

export interface Grant {
  /** Stable key — joins against GrantsInternalDoc. See Venue.id. */
  id?: string
  name?: string
  name_en?: string
  funder?: string
  funder_en?: string
  amount?: string
  amount_en?: string
  period?: string
  period_en?: string
  eligibility?: string
  eligibility_en?: string
  topics?: string
  topics_en?: string
  /** @deprecated public AIx-fit text — new entries put this in
   *  GrantsInternalDoc instead (gated), same as Venue.fit. */
  fit?: string
  fit_en?: string
  url?: string
  dates?: DateEntry[]
  checkedAt?: string
  /** True for a program known to run on a recurring (e.g. annual) cycle,
   *  even when we don't have a confirmed next-cycle date to show — only
   *  set when there's actual evidence of past recurrences, never assumed. */
  recurring?: boolean
  /** Plain-language note on how/when to check for the next call — never a
   *  guessed date, just where and how to look. */
  checkNote?: string
  checkNote_en?: string
}

/** AIx-internal editorial content about a grant: application status,
 *  who's involved, and why it is or isn't a fit — same gating and shape
 *  idea as VenueInternal. Lives in config/grants_internal, keyed by
 *  Grant.id, read-gated to admin/AIx members (see firestore.rules). */
export interface GrantInternal {
  status?: string
  status_en?: string
  note?: string
  note_en?: string
  /** Who's involved and in what role — kept internal since it names
   *  people and isn't public application-call data. */
  participants?: string
}

export type GrantsInternalDoc = Record<string, GrantInternal>

export interface GrantsDoc {
  grants?: Grant[]
  about?: string
  about_en?: string
  updatedAt?: string
}

export type GeoType = 'place' | 'org' | 'person' | 'event'

export interface GeoMention {
  date?: string
  src?: string
}

export interface GeoEntity {
  type?: GeoType
  country?: string
  isoN3?: string
  countryName?: string
  countryName_en?: string
  lat?: number
  lon?: number
  name?: string
  name_ja?: string
  mentions?: GeoMention[]
}

export async function fetchVenues(): Promise<VenuesDoc | null> {
  const snap = await getDoc(doc(contentDb, 'config', 'venues'))
  return snap.exists() ? (snap.data() as VenuesDoc) : null
}

export async function fetchGrants(): Promise<GrantsDoc | null> {
  const snap = await getDoc(doc(contentDb, 'config', 'grants'))
  return snap.exists() ? (snap.data() as GrantsDoc) : null
}

/** The AIx-internal venue notes/targets doc. Deliberately read through
 *  `db` (the signed-in "own" app), NOT `contentDb`: Firestore rules can
 *  only gate this by who's asking, and `contentDb` never signs in (see
 *  firebase.ts) so every read through it carries no auth at all. In
 *  production `db` and `contentDb` are the same underlying project
 *  (aix-daily-prod) anyway — see .env.production — so this still reads
 *  the one true doc; it only diverges in local dev, where `db` is the
 *  separate aix-daily-dev project and this doc won't exist (fine: that
 *  just means dev shows no internal notes, same as a non-member).
 *  Returns null both when the doc doesn't exist yet AND when Firestore
 *  rules refuse the read (not admin/AIx member) — callers can't tell
 *  those apart, and shouldn't need to: either way, the gated fields just
 *  don't show. */
export async function fetchVenuesInternal(): Promise<VenuesInternalDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'venues_internal'))
    return snap.exists() ? (snap.data() as VenuesInternalDoc) : null
  } catch {
    return null
  }
}

/** Admin-only: set one venue's internal note/target, merging into the
 *  existing doc (never overwriting other venues' entries). Also goes
 *  through `db`, for the same auth reason as fetchVenuesInternal. */
export async function setVenueInternal(venueId: string, patch: Partial<VenueInternal>) {
  await setDoc(doc(db, 'config', 'venues_internal'), { [venueId]: patch }, { merge: true })
}

/** Same idea as fetchVenuesInternal, for grants — see its comment for why
 *  this goes through `db` and not `contentDb`. */
export async function fetchGrantsInternal(): Promise<GrantsInternalDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'grants_internal'))
    return snap.exists() ? (snap.data() as GrantsInternalDoc) : null
  } catch {
    return null
  }
}

export async function setGrantInternal(grantId: string, patch: Partial<GrantInternal>) {
  await setDoc(doc(db, 'config', 'grants_internal'), { [grantId]: patch }, { merge: true })
}

/** A plain Google Maps search link for a free-text location — no
 *  geocoding, just the same "paste this into Maps" behavior a person
 *  would get clicking a maps.google.com search link. */
export function mapsUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`
}

export async function fetchGeo(): Promise<Record<string, GeoEntity>> {
  const snap = await getDocs(collection(contentDb, 'geo'))
  const out: Record<string, GeoEntity> = {}
  snap.forEach((d) => {
    out[d.id] = d.data() as GeoEntity
  })
  return out
}

/** Whole days between two YYYY-MM-DD dates (b - a). Null if either is missing. */
export function daysUntil(dateStr: string | undefined, fromDate: string): number | null {
  if (!dateStr) return null
  const a = new Date(`${fromDate}T00:00:00Z`).getTime()
  const b = new Date(`${dateStr}T00:00:00Z`).getTime()
  return Math.round((b - a) / 86400000)
}

/** Minimal country/E.164 helper for the phone sign-up flow (JP-first; a few others for travel/overseas partners). */
export interface Country {
  iso: string
  dial: string
  example: string
}

export const COUNTRIES: Country[] = [
  { iso: 'JP', dial: '+81', example: '90-1234-5678' },
  { iso: 'US', dial: '+1', example: '415-555-0100' },
  { iso: 'ID', dial: '+62', example: '812-3456-7890' },
  { iso: 'TH', dial: '+66', example: '81-234-5678' },
]

/** Convert a locally-formatted number plus a dial code into E.164, or null if it doesn't look like a phone number. */
export function toE164(raw: string, dial: string): string | null {
  const digits = raw.replace(/[^\d]/g, '').replace(/^0+/, '')
  if (digits.length < 6 || digits.length > 14) return null
  return `${dial}${digits}`
}

export function maskPhone(e164: string): string {
  if (!e164) return ''
  return e164.length <= 4 ? e164 : `${e164.slice(0, -4).replace(/\d/g, '•')}${e164.slice(-4)}`
}

// One-time stopgap: seed Firestore's `geo` collection (contentDb, read by
// the Map tab — see useVenuesGrantsMap.ts fetchGeo()) with the host
// cities of config/venues, so the Map tab shows *something* real instead
// of "no geocoded data yet".
//
// This is NOT the real pipeline the comments in useVenuesGrantsMap.ts
// describe ("a future daily task" extracting places/orgs/people MENTIONED
// in each day's digest items and geocoding them via Gemini). That's a
// separate, bigger Cloud Functions feature still to be built. This script
// only covers venue host cities — one slice of what the Map tab is meant
// to show eventually — using a small hardcoded city→coordinate lookup
// (approximate coordinates; good enough for a world-map dot, not for
// anything that needs precision).
//
// Run from the repo root:
//   node scripts/seed-geo-venues.mjs
//
// Needs the same Application Default Credentials as import-venues.mjs.
//
// Re-running this is safe: each venue's geo doc is fully overwritten
// (doc id `venue-<venueId>`), and nothing else in the `geo` collection is
// touched.

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import admin from 'firebase-admin'

const __dirname = dirname(fileURLToPath(import.meta.url))

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'aix-daily-prod',
})
const db = admin.firestore()

// Approximate city centroids. Keys are matched as a case-insensitive
// substring against each venue's free-text `location` field, longest key
// first, so "Atlanta, Georgia, USA" matches before a bare "USA" would.
// countryName/countryName_en/isoN3 follow the ISO 3166-1 alpha-3 + common
// English/Japanese country name used elsewhere in this app (see Map tab).
const CITIES = [
  ['tokyo', { lat: 35.6762, lon: 139.6503, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['osaka', { lat: 34.6937, lon: 135.5023, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['kyoto', { lat: 35.0116, lon: 135.7681, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['fukuoka', { lat: 33.5904, lon: 130.4017, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['北九州', { lat: 33.8834, lon: 130.8752, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['熊本', { lat: 32.8032, lon: 130.7079, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['りんくう', { lat: 34.4167, lon: 135.3167, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['dublin', { lat: 53.3498, lon: -6.2603, isoN3: 'IRL', countryName: 'アイルランド', countryName_en: 'Ireland' }],
  ['graz', { lat: 47.0707, lon: 15.4395, isoN3: 'AUT', countryName: 'オーストリア', countryName_en: 'Austria' }],
  ['limassol', { lat: 34.6786, lon: 33.0412, isoN3: 'CYP', countryName: 'キプロス', countryName_en: 'Cyprus' }],
  ['jogjakarta', { lat: -7.7956, lon: 110.3695, isoN3: 'IDN', countryName: 'インドネシア', countryName_en: 'Indonesia' }],
  ['yogyakarta', { lat: -7.7956, lon: 110.3695, isoN3: 'IDN', countryName: 'インドネシア', countryName_en: 'Indonesia' }],
  ['surabaya', { lat: -7.2575, lon: 112.7521, isoN3: 'IDN', countryName: 'インドネシア', countryName_en: 'Indonesia' }],
  ['kaohsiung', { lat: 22.6273, lon: 120.3014, isoN3: 'TWN', countryName: '台湾', countryName_en: 'Taiwan' }],
  ['huntington beach', { lat: 33.6603, lon: -117.9992, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['mainz', { lat: 49.9929, lon: 8.2473, isoN3: 'DEU', countryName: 'ドイツ', countryName_en: 'Germany' }],
  ['honolulu', { lat: 21.3069, lon: -157.8583, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['seoul', { lat: 37.5665, lon: 126.978, isoN3: 'KOR', countryName: '韓国', countryName_en: 'South Korea' }],
  ['hong kong', { lat: 22.3193, lon: 114.1694, isoN3: 'HKG', countryName: '香港', countryName_en: 'Hong Kong' }],
  ['heraklion', { lat: 35.3387, lon: 25.1442, isoN3: 'GRC', countryName: 'ギリシャ', countryName_en: 'Greece' }],
  ['pittsburgh', { lat: 40.4406, lon: -79.9959, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['providence', { lat: 41.824, lon: -71.4128, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['renton', { lat: 47.4829, lon: -122.2171, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['rabat', { lat: 34.0209, lon: -6.8416, isoN3: 'MAR', countryName: 'モロッコ', countryName_en: 'Morocco' }],
  ['goa', { lat: 15.2993, lon: 74.124, isoN3: 'IND', countryName: 'インド', countryName_en: 'India' }],
  ['hanoi', { lat: 21.0278, lon: 105.8342, isoN3: 'VNM', countryName: 'ベトナム', countryName_en: 'Vietnam' }],
  ['san francisco', { lat: 37.7749, lon: -122.4194, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['bari', { lat: 41.1171, lon: 16.8719, isoN3: 'ITA', countryName: 'イタリア', countryName_en: 'Italy' }],
  ['madrid', { lat: 40.4168, lon: -3.7038, isoN3: 'ESP', countryName: 'スペイン', countryName_en: 'Spain' }],
  ['bangkok', { lat: 13.7563, lon: 100.5018, isoN3: 'THA', countryName: 'タイ', countryName_en: 'Thailand' }],
  ['boulder', { lat: 40.015, lon: -105.2705, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['copenhagen', { lat: 55.6761, lon: 12.5683, isoN3: 'DNK', countryName: 'デンマーク', countryName_en: 'Denmark' }],
  ['atlanta', { lat: 33.749, lon: -84.388, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['detroit', { lat: 42.3314, lon: -83.0458, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['mexico city', { lat: 19.4326, lon: -99.1332, isoN3: 'MEX', countryName: 'メキシコ', countryName_en: 'Mexico' }],
  ['anaheim', { lat: 33.8366, lon: -117.9143, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['vancouver', { lat: 49.2827, lon: -123.1207, isoN3: 'CAN', countryName: 'カナダ', countryName_en: 'Canada' }],
  ['rio de janeiro', { lat: -22.9068, lon: -43.1729, isoN3: 'BRA', countryName: 'ブラジル', countryName_en: 'Brazil' }],
  ['montr', { lat: 45.5017, lon: -73.5673, isoN3: 'CAN', countryName: 'カナダ', countryName_en: 'Canada' }], // montreal / montréal
  ['san jose', { lat: 37.3382, lon: -121.8863, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['sydney', { lat: -33.8688, lon: 151.2093, isoN3: 'AUS', countryName: 'オーストラリア', countryName_en: 'Australia' }],
  ['laguna hills', { lat: 33.6081, lon: -117.7081, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['shenyang', { lat: 41.8057, lon: 123.4315, isoN3: 'CHN', countryName: '中国', countryName_en: 'China' }],
  ['athens', { lat: 37.9838, lon: 23.7275, isoN3: 'GRC', countryName: 'ギリシャ', countryName_en: 'Greece' }],
  ['helsinki', { lat: 60.1699, lon: 24.9384, isoN3: 'FIN', countryName: 'フィンランド', countryName_en: 'Finland' }],
  ['wellington', { lat: -41.2865, lon: 174.7762, isoN3: 'NZL', countryName: 'ニュージーランド', countryName_en: 'New Zealand' }],
  ['minami-osawa', { lat: 35.6118, lon: 139.3831, isoN3: 'JPN', countryName: '日本', countryName_en: 'Japan' }],
  ['ho chi minh', { lat: 10.8231, lon: 106.6297, isoN3: 'VNM', countryName: 'ベトナム', countryName_en: 'Vietnam' }],
  ['chiang rai', { lat: 19.9105, lon: 99.8406, isoN3: 'THA', countryName: 'タイ', countryName_en: 'Thailand' }],
  ['pisa', { lat: 43.7228, lon: 10.4017, isoN3: 'ITA', countryName: 'イタリア', countryName_en: 'Italy' }],
  ['baltimore', { lat: 39.2904, lon: -76.6122, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['boston', { lat: 42.3601, lon: -71.0589, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['veszpr', { lat: 47.0931, lon: 17.9091, isoN3: 'HUN', countryName: 'ハンガリー', countryName_en: 'Hungary' }],
  ['munich', { lat: 48.1351, lon: 11.582, isoN3: 'DEU', countryName: 'ドイツ', countryName_en: 'Germany' }],
  ['xiamen', { lat: 24.4798, lon: 118.0894, isoN3: 'CHN', countryName: '中国', countryName_en: 'China' }],
  ['southampton', { lat: 50.9097, lon: -1.4044, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['hamburg', { lat: 53.5511, lon: 9.9937, isoN3: 'DEU', countryName: 'ドイツ', countryName_en: 'Germany' }],
  ['oulu', { lat: 65.0121, lon: 25.4651, isoN3: 'FIN', countryName: 'フィンランド', countryName_en: 'Finland' }],
  ['denver', { lat: 39.7392, lon: -104.9903, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['amsterdam', { lat: 52.3676, lon: 4.9041, isoN3: 'NLD', countryName: 'オランダ', countryName_en: 'Netherlands' }],
  ['são paulo', { lat: -23.5505, lon: -46.6333, isoN3: 'BRA', countryName: 'ブラジル', countryName_en: 'Brazil' }],
  ['riverside', { lat: 33.9533, lon: -117.3962, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['abu dhabi', { lat: 24.4539, lon: 54.3773, isoN3: 'ARE', countryName: 'アラブ首長国連邦', countryName_en: 'UAE' }],
  ['london', { lat: 51.5072, lon: -0.1276, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['chicago', { lat: 41.8781, lon: -87.6298, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['dallas', { lat: 32.7767, lon: -96.797, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['phoenix', { lat: 33.4484, lon: -112.074, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['buena vista', { lat: 28.3852, lon: -81.5639, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['zurich', { lat: 47.3769, lon: 8.5417, isoN3: 'CHE', countryName: 'スイス', countryName_en: 'Switzerland' }],
  ['auckland', { lat: -36.8485, lon: 174.7633, isoN3: 'NZL', countryName: 'ニュージーランド', countryName_en: 'New Zealand' }],
  ['pullman', { lat: 46.7298, lon: -117.1817, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['chemnitz', { lat: 50.8278, lon: 12.9214, isoN3: 'DEU', countryName: 'ドイツ', countryName_en: 'Germany' }],
  ['singapore', { lat: 1.3521, lon: 103.8198, isoN3: 'SGP', countryName: 'シンガポール', countryName_en: 'Singapore' }],
  ['rome', { lat: 41.9028, lon: 12.4964, isoN3: 'ITA', countryName: 'イタリア', countryName_en: 'Italy' }],
  ['melbourne', { lat: -37.8136, lon: 144.9631, isoN3: 'AUS', countryName: 'オーストラリア', countryName_en: 'Australia' }],
  ['guangzhou', { lat: 23.1291, lon: 113.2644, isoN3: 'CHN', countryName: '中国', countryName_en: 'China' }],
  ['hengqin', { lat: 22.1198, lon: 113.5331, isoN3: 'CHN', countryName: '中国', countryName_en: 'China' }],
  ['belo horizonte', { lat: -19.9167, lon: -43.9345, isoN3: 'BRA', countryName: 'ブラジル', countryName_en: 'Brazil' }],
  ['lancaster', { lat: 54.0466, lon: -2.8007, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['the hague', { lat: 52.0705, lon: 4.3007, isoN3: 'NLD', countryName: 'オランダ', countryName_en: 'Netherlands' }],
  ['york', { lat: 53.96, lon: -1.0873, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['seattle', { lat: 47.6062, lon: -122.3321, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['macau', { lat: 22.1987, lon: 113.5439, isoN3: 'MAC', countryName: 'マカオ', countryName_en: 'Macau' }],
  ['utrecht', { lat: 52.0907, lon: 5.1214, isoN3: 'NLD', countryName: 'オランダ', countryName_en: 'Netherlands' }],
  ['leeds', { lat: 53.8008, lon: -1.5491, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['malmö', { lat: 55.605, lon: 13.0038, isoN3: 'SWE', countryName: 'スウェーデン', countryName_en: 'Sweden' }],
  ['toronto', { lat: 43.6532, lon: -79.3832, isoN3: 'CAN', countryName: 'カナダ', countryName_en: 'Canada' }],
  ['coimbra', { lat: 40.2033, lon: -8.4103, isoN3: 'PRT', countryName: 'ポルトガル', countryName_en: 'Portugal' }],
  ['edinburgh', { lat: 55.9533, lon: -3.1883, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['naples', { lat: 40.8518, lon: 14.2681, isoN3: 'ITA', countryName: 'イタリア', countryName_en: 'Italy' }],
  ['eindhoven', { lat: 51.4416, lon: 5.4697, isoN3: 'NLD', countryName: 'オランダ', countryName_en: 'Netherlands' }],
  ['salt lake city', { lat: 40.7608, lon: -111.891, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['albuquerque', { lat: 35.0844, lon: -106.6504, isoN3: 'USA', countryName: 'アメリカ合衆国', countryName_en: 'USA' }],
  ['shenzhen', { lat: 22.5431, lon: 114.0579, isoN3: 'CHN', countryName: '中国', countryName_en: 'China' }],
  ['lille', { lat: 50.6292, lon: 3.0573, isoN3: 'FRA', countryName: 'フランス', countryName_en: 'France' }],
  ['manchester', { lat: 53.4808, lon: -2.2426, isoN3: 'GBR', countryName: 'イギリス', countryName_en: 'UK' }],
  ['barcelona', { lat: 41.3874, lon: 2.1686, isoN3: 'ESP', countryName: 'スペイン', countryName_en: 'Spain' }],
  ['vinh long', { lat: 10.2537, lon: 105.9722, isoN3: 'VNM', countryName: 'ベトナム', countryName_en: 'Vietnam' }],
  ['hamilton', { lat: -37.787, lon: 175.2793, isoN3: 'NZL', countryName: 'ニュージーランド', countryName_en: 'New Zealand' }],
  ['paris', { lat: 48.8566, lon: 2.3522, isoN3: 'FRA', countryName: 'フランス', countryName_en: 'France' }],
  ['malm', { lat: 55.605, lon: 13.0038, isoN3: 'SWE', countryName: 'スウェーデン', countryName_en: 'Sweden' }], // "Malmö" with mangled encoding
]

function geocode(location) {
  const hay = (location || '').toLowerCase()
  for (const [key, g] of CITIES) {
    if (hay.includes(key)) return g
  }
  return null
}

async function main() {
  const publicDoc = JSON.parse(
    await readFile(join(__dirname, 'venues_public.json'), 'utf8'),
  )
  const today = new Date().toISOString().slice(0, 10)
  let written = 0
  let skipped = 0
  const batch = db.batch()
  for (const v of publicDoc.venues ?? []) {
    if (!v.id || !v.location) {
      skipped++
      continue
    }
    const g = geocode(v.location)
    if (!g) {
      skipped++
      continue
    }
    const ref = db.collection('geo').doc(`venue-${v.id}`)
    batch.set(ref, {
      type: 'event',
      name: v.short || v.name || v.id,
      name_ja: v.name || v.short || v.id,
      country: g.isoN3,
      isoN3: g.isoN3,
      countryName: g.countryName,
      countryName_en: g.countryName_en,
      lat: g.lat,
      lon: g.lon,
      mentions: [{ date: today, src: 'venue' }],
    })
    written++
  }
  await batch.commit()
  console.log(`geo: wrote ${written} venue host-city entries, skipped ${skipped} (no match or missing location/id).`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

// Fallback WMI (World Manufacturer Identifier, VIN chars 1-3) table for manufacturers NHTSA's
// vPIC doesn't cover — vPIC is US-market-registration-scoped and blind to anything never
// imported to the US, confirmed empirically: a real Lada VIN (XTA210990YXXXXXXX) returns nothing
// from BOTH decodevinvalues and vPIC's own decodewmi endpoint (checked directly, 2026-08-18).
// See [[project-sportavto35-vin-search]] in memory for the full landscape (no free full decoder
// exists for these manufacturers — this WMI table is the temporary stopgap, not a real decoder).
//
// Sourced from ru.wikipedia.org/wiki/VIN and en.wikipedia.org/wiki/Vehicle_identification_number
// (cross-checked between both language editions), plus XTA independently confirmed against a
// real customer Lada VIN earlier in this project. This gives manufacturer + assembly city ONLY —
// never model/year/engine, which needs each manufacturer's own VDS (chars 4-8) structure; that
// isn't publicly documented for these makers. Re-verify against a more authoritative source
// (e.g. a licensed WMI registry) before relying on this for anything beyond a rough fallback.
// `ravenolBrand` — this manufacturer's exact `brand` slug in our own scraped ravenol_fitment_raw
// table (see scripts/scrape_ravenol_fitment.mjs), used by getPhoto() (vehicleCatalog.js) to pull
// RAVENOL's own brand-logo image for a make-only VIN result — tried first, since it's a single
// party we already trust and have real data from, before ever falling back to a public search.
// `photoQuery` — a disambiguating Wikidata search term, used only when RAVENOL doesn't carry that
// brand at all (e.g. KAMAZ — RAVENOL's catalog is passenger cars/light trucks, no heavy trucks).
// The bare make name alone is NOT safe to search Wikidata with: plain "Changan" resolves to Xi'an
// (its old historical name, an alias) before the car manufacturer, which showed a Xi'an
// bell-tower photo captioned as a car — confirmed live 2026-08-31. Every photoQuery below was
// hand-verified to resolve Wikidata's wbsearchentities to the actual manufacturer as the first
// result, not just guessed — re-check before trusting a newly added one the same way.
export const WMI_TABLE = {
  // cars-base.ru's own catalog entry is "Lada (ВАЗ)", not plain "Lada" — confirmed 2026-08-21
  // after discovering this mismatch silently zeroed out every Lada fitment match attempt (both
  // RAVENOL and maslomarket matchers resolve makes against the live cars-base.ru list, so a make
  // string that doesn't exist there verbatim just never matches, with no error). Every other
  // place that produces a Lada make string must use this exact spelling too — see
  // vehicleCatalog.js's vin01Fallback and import_vin_1c_lookup.mjs's vaz alias.
  XTA: { make: 'Lada (ВАЗ)', city: 'АвтоВАЗ, Тольятти', ravenolBrand: 'lada', photoQuery: 'Lada Vesta' },
  XTT: { make: 'UAZ', city: 'УАЗ, Ульяновск', ravenolBrand: 'uaz', photoQuery: 'UAZ Patriot' },
  XTH: { make: 'ГАЗ', city: 'ГАЗ, Нижний Новгород', ravenolBrand: 'gaz', photoQuery: 'GAZ Gazelle' },
  X78: { make: 'ГАЗ', city: 'ГАЗ, Нижний Новгород', ravenolBrand: 'gaz', photoQuery: 'GAZ Gazelle' },
  X96: { make: 'ГАЗ', city: 'ГАЗ, Нижний Новгород', ravenolBrand: 'gaz', photoQuery: 'GAZ Gazelle' },
  // No RAVENOL entry for KAMAZ (heavy trucks, outside their catalog) — Wikidata fallback only.
  XTC: { make: 'KAMAZ', city: 'КАМАЗ, Набережные Челны', photoQuery: 'Kamaz' },
  L6T: { make: 'Geely', city: 'Geely, Китай', ravenolBrand: 'geely', photoQuery: 'Geely Auto' },
  LB3: { make: 'Geely', city: 'Geely, Китай', ravenolBrand: 'geely', photoQuery: 'Geely Auto' },
  LGW: { make: 'Haval', city: 'Great Wall/Haval, Китай', ravenolBrand: 'haval', photoQuery: 'Haval H6' },
  // Confirmed via RAVENOL's own authenticated VIN decoder (shop.ravenol.ru/getvinsearch) on a
  // real query 2026-08-31: LS4ASE2E1RXXXXXXX -> Changan UNI-S (CS55 Plus), 2024 — not a guess.
  LS4: { make: 'Changan', city: 'Changan, Китай', ravenolBrand: 'changan', photoQuery: 'Changan Automobile' },
  LS5: { make: 'Changan', city: 'Changan, Китай', ravenolBrand: 'changan', photoQuery: 'Changan Automobile' },
  LJ1: { make: 'JAC', city: 'JAC Motors, Китай', ravenolBrand: 'jac', photoQuery: 'JAC Group' },
  LFP: { make: 'FAW', city: 'FAW, Китай', ravenolBrand: 'faw', photoQuery: 'FAW Group' },
  LC0: { make: 'BYD', city: 'BYD, Китай', ravenolBrand: 'byd', photoQuery: 'BYD Auto' },
  LA9: { make: 'BYD', city: 'BYD, Китай', ravenolBrand: 'byd', photoQuery: 'BYD Auto' },
  LVV: { make: 'Chery', city: 'Chery, Китай', ravenolBrand: 'chery', photoQuery: 'Chery Automobile' },
}

export function lookupWmi(vin) {
  const wmi = vin.slice(0, 3).toUpperCase()
  return WMI_TABLE[wmi] ?? null
}

// VIN position 10 (model year) — the standard worldwide letter/digit table (same one NHTSA and
// every other decoder uses, codified in US 49 CFR 565.15 but applied universally since it's just
// how ISO 3779-style VINs are built). The code repeats on a 30-year cycle (e.g. "T" = 1996 or
// 2026), so a bare code is ambiguous; resolved here by picking whichever candidate isn't in the
// future and is closest to today — the right default for currently-serviced vehicles, wrong only
// for genuinely 30+-year-old cars, which is an acceptable miss for this stopgap.
const YEAR_CODES = 'ABCDEFGHJKLMNPRSTVWXY123456789'
export function decodeModelYear(vin) {
  const code = vin[9]?.toUpperCase()
  const idx = YEAR_CODES.indexOf(code)
  if (idx === -1) return undefined
  const older = 1980 + idx
  const newer = older + 30
  const now = new Date().getFullYear()
  return newer <= now ? newer : older
}

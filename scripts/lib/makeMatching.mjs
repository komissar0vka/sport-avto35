// Shared helper for matching an external source's car-make spelling against our own catalog
// (cars-base.ru, the same live endpoint the frontend's makes/models dropdowns use) — used by
// every fitment matcher (RAVENOL, maslomarket) plus the shadow/backfill diagnostic scripts, so
// they can never drift into different normalization rules again.
//
// Real bug this fixes (found 2026-08-21): cars-base.ru's actual Lada entry is "Lada (ВАЗ)", not
// plain "Lada". The original normalizeKey only stripped spaces/dashes, so "Lada (ВАЗ)" normalized
// to "lada(ваз)" while an external source's "lada" slug normalized to "lada" — no match, ever,
// silently. Every fitment-matching attempt for Lada failed with zero errors for as long as this
// bug existed. Fix: strip a trailing "(...)" annotation entirely before the space/dash stripping,
// on BOTH sides, so "Lada (ВАЗ)" and "lada" both normalize to "lada".
export function normalizeMakeKey(name) {
  return name
    .replace(/\s*\([^)]*\)\s*$/, '') // drop a trailing "(...)" annotation, e.g. "(ВАЗ)"
    .toLowerCase()
    .replace(/[\s-]/g, '')
}

// Fetches cars-base.ru once and returns a normalized-key -> canonical-name map plus a resolver.
export async function loadCatalogMakes() {
  const res = await fetch('https://api.cars-base.ru/full')
  const json = await res.json()
  const byKey = new Map()
  for (const mark of json.data ?? []) {
    const name = mark.name?.trim()
    if (name) byKey.set(normalizeMakeKey(name), name)
  }
  return {
    byKey,
    resolve(externalSlug) {
      return byKey.get(normalizeMakeKey(externalSlug)) ?? null
    },
  }
}

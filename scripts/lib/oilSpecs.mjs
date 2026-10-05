// Shared parsing rules for oil specifications (SAE/ACEA/API/ILSAC/JASO/dexos/OEM approvals).
// Used by both normalize_oil_specs.mjs (builds product_oil_specs + oem_approval_codes) and
// match_ravenol_fitment.mjs (matches against ravenol_fitment_raw) — kept in one place so the two
// never drift into recognizing different code shapes.
//
// OEM_FAMILIES moved here unchanged from match_ravenol_fitment.mjs's original inline copy — see
// that file's git history / project-sportavto35-vin-search memory for why the makes-scoping
// exists (RAVENOL's page for a car lists the recommended oil's FULL cert sheet, not the car's
// actual requirements — a code only counts as real evidence for the make its own family covers).
export const OEM_FAMILIES = [
  { family: 'vw', pattern: /\bvw\s?\d{3}[\s.]?\d{2}\b/gi, makes: ['Volkswagen', 'Audi', 'Skoda', 'SEAT'] },
  { family: 'mb', pattern: /\bmb[-\s]?(?:approval)?\s?\d{3}[\s.]?\d{1,2}\b/gi, makes: ['Mercedes-Benz'] },
  { family: 'bmw', pattern: /\bbmw\s?(?:longlife|ll)[-\s]?\d{2}\b/gi, makes: ['BMW'] },
  // Tolerates both "-C913D" (letter+digits butted against the dash) and "M2C 913D" (a stray
  // space before the digit block, seen in real 1C copy) — the original tighter pattern silently
  // truncated the suffix (only matching up to "M2C200-" and dropping the "C3"/"D2" trailer)
  // because `-?[a-z]?` let the regex stop at a valid word boundary before consuming the suffix.
  { family: 'ford', pattern: /\bford\s?wss-?m\d[a-z]?\s?\d{3,4}(?:[\s-]?[a-z]\d?)?\b/gi, makes: ['Ford'] },
  { family: 'gm', pattern: /\b(dexos\d?|gm[-\s]?(?:gm-)?ll[-\s]?[a-z][-\s]?\d{3})\b/gi, makes: ['Chevrolet', 'Opel', 'Cadillac', 'Buick', 'GMC', 'Vauxhall'] },
  // RN codes come in both the older 4-digit form (RN 0700/0710) and the newer 2-digit form (RN17).
  { family: 'renault', pattern: /\brenault\s?rn\s?\d{2,4}\b/gi, makes: ['Renault', 'Dacia'] },
  { family: 'porsche', pattern: /\bporsche\s?[a-z]\d{2}\b/gi, makes: ['Porsche'] },
  { family: 'psa', pattern: /\bpsa\s?b7\d\s?\d{4}\b/gi, makes: ['Peugeot', 'Citroen'] },
  { family: 'chrysler', pattern: /\bchrysler\s?ms-?\d{4,5}\b/gi, makes: ['Chrysler', 'Dodge', 'Jeep', 'Ram'] },
  { family: 'fiat', pattern: /\bfiat\s?9\.\d{5}-?[a-z]?\d?\b/gi, makes: ['Fiat', 'Alfa Romeo', 'Lancia'] },
  { family: 'volvo', pattern: /\bvolvo\s?vcc[-\s]?rbs0\d{3}[-\s]?\d{3}\b/gi, makes: ['Volvo'] },
  { family: 'man', pattern: /\bman\s?m\s?\d{3,4}\b/gi, makes: ['MAN'] },
  { family: 'iveco', pattern: /\biveco\s?[\d-]{4,}\b/gi, makes: ['Iveco'] },
]

export function normalizeCode(code) {
  return code
    .toLowerCase()
    .replace(/approval/g, '')
    .replace(/longlife/g, 'll')
    .replace(/[\s.\-]/g, '')
}

export function oemFamilyForCode(code) {
  for (const f of OEM_FAMILIES) {
    f.pattern.lastIndex = 0
    if (f.pattern.test(code)) return f
  }
  return null
}

// Returns [{ raw, id (normalized), family, makes }] for every recognized OEM approval code found
// in free text — the canonical extraction step both the normalizer and the matcher call.
export function extractOemApprovals(text) {
  if (!text) return []
  const found = new Map() // normalized id -> { raw, family, makes }
  for (const f of OEM_FAMILIES) {
    f.pattern.lastIndex = 0
    for (const m of text.matchAll(f.pattern)) {
      const raw = m[0].trim()
      const id = normalizeCode(raw)
      if (!found.has(id)) found.set(id, { raw, family: f.family, makes: f.makes })
    }
  }
  return [...found.entries()].map(([id, v]) => ({ id, ...v }))
}

// Real, known API service categories only (not an open-ended regex) — avoids false-positiving on
// unrelated two-letter tokens in free text.
const API_CODES = ['SA', 'SB', 'SC', 'SD', 'SE', 'SF', 'SG', 'SH', 'SJ', 'SL', 'SM', 'SN', 'SP', 'CA', 'CB', 'CC', 'CD', 'CE', 'CF-2', 'CF-4', 'CF', 'CG-4', 'CH-4', 'CI-4', 'CJ-4', 'CK-4']
const API_PATTERN = new RegExp(`\\b(${API_CODES.join('|')})\\b`, 'g')

// ACEA classes are a letter (A/B/C/E) + single digit — a distinct shape from API's two-letter
// codes, so no ambiguity between the two patterns in practice.
const ACEA_PATTERN = /\b([ABCE][1-9])\b/g

// Tolerates "5W-30" (our 1C product titles) and "5w 30" (RAVENOL's oil_product_name strings,
// space instead of a dash) — found by the shadow-eval diagnostic returning zero SAE matches
// against real RAVENOL data despite a visibly-parseable "ravenol smp 5w 30" sitting right there.
const SAE_PATTERN = /\b(\d{1,2}w[-\s]?\d{2,3})\b/gi
const ILSAC_PATTERN = /\bgf-?([456][ab]?)\b/gi
const JASO_PATTERN = /\bjaso\s?(ma2?|dl-?1|dh-?2|fc|fb)\b/gi
const DEXOS_PATTERN = /\b(dexos\d?[a-z]?)\b/gi

function uniqMatches(pattern, text, transform = (m) => m[1] ?? m[0]) {
  pattern.lastIndex = 0
  const seen = new Set()
  for (const m of text.matchAll(pattern)) seen.add(transform(m).toUpperCase())
  return [...seen]
}

// Parses one product's combined title+description text into normalized spec fields. Does NOT
// touch the DB — pure function, kept separate so it can be unit-tested/spot-checked in isolation
// before trusting it against the full catalog.
export function parseOilSpecs(text) {
  if (!text) return { sae: null, acea: [], api: [], ilsac: [], jaso: [], dexos: [], oemApprovals: [] }
  const oemApprovals = extractOemApprovals(text)
  // OEM approval codes (Ford's "WSS-M2C200-C3" especially) can end in an ACEA-shaped suffix
  // ("C3") that isn't an independent ACEA mention — blank out every matched OEM code's raw span
  // before running ACEA extraction so its trailing letter+digit doesn't get double-counted.
  let acaeSourceText = text
  for (const a of oemApprovals) acaeSourceText = acaeSourceText.split(a.raw).join(' '.repeat(a.raw.length))

  const saeMatches = uniqMatches(SAE_PATTERN, text, (m) => m[1].toUpperCase().replace(/W[-\s]?/, 'W-'))
  return {
    sae: saeMatches[0] ?? null,
    acea: uniqMatches(ACEA_PATTERN, acaeSourceText),
    api: uniqMatches(API_PATTERN, text),
    ilsac: uniqMatches(ILSAC_PATTERN, text, (m) => `GF-${m[1].toUpperCase()}`),
    jaso: uniqMatches(JASO_PATTERN, text, (m) => m[1].toUpperCase()),
    dexos: uniqMatches(DEXOS_PATTERN, text),
    oemApprovals,
  }
}

// Diagnostic-only comparison of one oil (from product_oil_specs) against RAVENOL's evidence
// sample for an OEM code — deliberately a pure function, no DB access, for shadow-running and
// unit-checking in isolation.
//
// IMPORTANT — this does NOT decide fitment and never should. Fitment contract, fixed after a real
// shadow-mode run against the 897 approved rows turned up 274/897 (31%) apparent "mismatches":
//
//   FITMENT        — OEM approval match only. The one thing that actually gates certain/questionable.
//   PRODUCT INFO   — SAE/ACEA/API/ILSAC/JASO/dexos of the oil itself. Display/filter only, never compared.
//   (missing)      — the vehicle's *actual required* SAE/ACEA/API. We do not have an authoritative
//                    source for this. RAVENOL's oil_product_name is what THEY recommend for a handful
//                    of modifications, not an exhaustive list of every SAE grade an OEM code permits —
//                    treating it as "the requirement" produced a 31% false-positive rate in practice
//                    (VW 502.00 alone is genuinely held by 0W-30 through 5W-50 oils; RAVENOL's catalog
//                    just doesn't happen to show all of them for a given car). Don't rebuild this
//                    comparison as a fitment gate until a real authoritative per-engine spec source
//                    exists — see project-sportavto35-vin-search memory for why TecDoc-class data is
//                    the only thing that would actually close this gap.
//
// So `sae.observation` below is exactly that — an observation against a known-incomplete sample,
// named to make that limitation impossible to misread later ('not_seen_in_sample', not 'conflict'
// or 'mismatch' — a future reader seeing "274 conflicts" would reasonably assume 274 bad fitment
// rows, which is not what this is).
export function evaluateOilAgainstRequirement(oilSpec, requirement) {
  const requiredOem = requirement.oem ?? []
  const oemMatched = requiredOem.filter((id) => oilSpec.oemApprovals.includes(id))

  const sampleSae = requirement.sae ?? [] // SAE grades RAVENOL's sample happened to show for this OEM code — NOT an exhaustive requirement
  let saeObservation
  if (!sampleSae.length) saeObservation = 'no_sample'
  else if (!oilSpec.sae) saeObservation = 'oil_sae_unparsed'
  else if (sampleSae.includes(oilSpec.sae)) saeObservation = 'seen_in_sample'
  else saeObservation = 'not_seen_in_sample'

  return {
    oem: { matched: oemMatched, required: requiredOem, missing: requiredOem.filter((id) => !oemMatched.includes(id)) },
    sae: { observation: saeObservation, oil: oilSpec.sae, sample: sampleSae },
    acea: { oil: oilSpec.acea ?? [], note: 'informational — no authoritative per-vehicle ACEA requirement source' },
    api: { oil: oilSpec.api ?? [], note: 'informational — no authoritative per-vehicle API requirement source' },
  }
}

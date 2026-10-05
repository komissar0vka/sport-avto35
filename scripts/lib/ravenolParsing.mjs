// Parsing helpers for RAVENOL's own scraped text (full_title) — kept separate from
// scripts/lib/oilSpecs.mjs (that file is about OUR products' oil specs; this one is about
// RAVENOL's vehicle-side catalog text). Pure functions, no DB, so each format fix is a fixture +
// test, not a guess re-run against prod.

// Old version was `/\b(\d\.\d)\b/` — the trailing \b required a boundary right after the second
// digit, which silently fails whenever a letter is butted directly against it with no space
// ("1.0T", "0.9TwinAir", "1.3TD") since digit and letter are both \w characters, so there's no
// boundary between them. Confirmed via a full-table audit: 1,720 rows lose a real, already-present
// displacement this way (see project-sportavto35-vin-search memory). Fix: keep requiring a real
// digit-dot-digit shape (so "123 kW" and "2020" still never match — neither contains a
// single-digit.single-digit pattern), but replace the trailing \b with a negative lookahead that
// only rejects being followed by ANOTHER digit or dot (so "1.25"/version-number-like text doesn't
// get truncated into a fake "1.2") — letters, spaces, end-of-string, and punctuation are all fine
// right after.
const DISPLACEMENT_PATTERN = /\b(\d\.\d)(?![.\d])/

export function extractDisplacement(fullTitle) {
  if (!fullTitle) return null
  return fullTitle.match(DISPLACEMENT_PATTERN)?.[1] ?? null
}

// Turns "customer needs 5.2 L of an oil compatible with their car" into a real, buyable set of
// cans — never picks the cheapest single can blindly (that's how you tell a customer to buy 1 L
// of oil for a 5.2 L job). Two things happen here that are deliberately kept apart:
//
//   1. Grouping same-line SKUs together (different can sizes of literally the same oil, e.g.
//      "ADDINOL GIGA LIGHT MV LL 5W-30 ... 1л" and "...5л" are the same product in two sizes) —
//      see familyKey().
//   2. Given one such group, finding the best combination of cans to cover the required volume —
//      see findOilKit(). "Best" is ranked, strictly in this order, matching the ТЗ:
//        a) covers the required volume at all (mandatory — short of it isn't a candidate)
//        b) fewest cans
//        c) cheapest total price
//      A combo fully sourceable from ONE shop's own stock is preferred over an equally-ranked
//      combo that needs several — see planOilKit(), which runs findOilKit() once per shop plus
//      once globally and picks the best satisfiable single shop before ever falling back to a
//      cross-shop combo.

// "... 5л масло моторное (4)" / "... 1л" / "... 0.5л" — the pack volume always appears as a
// bare number immediately before "л" in 1C's own title text (confirmed across masla-motornye's
// real catalog — see product_oil_specs sample data). Anchored on whitespace/paren before the
// digit so it doesn't also match a stray "35л" inside an unrelated code. NB: no trailing `\b` —
// JS regex `\b` is ASCII-word-boundary only and silently fails right after a Cyrillic letter like
// "л" (same pitfall already documented in vehicleCatalog.js's vin01Fallback) — a following space
// is guaranteed by the title format, so nothing else is needed here.
// Leading boundary allows a closing paren too — real 1C titles sometimes have no space at all
// ("...(синт)1л масло моторное (12)") — confirmed against the live masla-motornye catalog.
const VOLUME_RE = /(?:^|[\s(),])(\d+(?:[.,]\d+)?)\s*л(?=[\s)]|$)/i

export function parseVolumeLiters(title) {
  const m = title.match(VOLUME_RE)
  if (!m) return null
  return Number(m[1].replace(',', '.'))
}

// The product's identity with the pack size stripped out — two SKUs with the same key are the
// same oil in different cans. Deliberately brand + text-up-to-the-volume-token rather than
// brand + spec fingerprint (sae/acea/oem_approvals): two genuinely different oils can legitimately
// share an identical spec fingerprint (e.g. two different viscosity grades both cleared for the
// same OEM code isn't possible, but two different *lines* at the same viscosity+approvals is),
// so the title is the more honest "is this literally the same product" signal here.
export function familyKey(brand, title) {
  const idx = title.search(VOLUME_RE)
  const withoutVolume = idx === -1 ? title : title.slice(0, idx)
  return `${(brand || '').trim().toLowerCase()}|${withoutVolume.trim().toLowerCase()}`
}

const MAX_CANS = 6 // nobody's buying 7 separate cans to make up one job's worth of oil
const MAX_STOCK_PER_SIZE = 8 // bound the search even when a SKU has huge stock — once smaller
// counts already exist, more than this many identical cans of one size never wins anyway

function compareRank(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

// Recursive multiset enumeration: distributes exactly `remaining` cans across sizes[index..],
// respecting each size's own stock cap. Small search space by construction (few distinct can
// sizes per oil line, MAX_CANS capped) — a plain recursive walk is plenty fast, no solver needed.
function enumerate(sizes, remaining, counts, index, onComplete) {
  if (index === sizes.length) {
    if (remaining === 0) onComplete(counts)
    return
  }
  const cap = Math.min(sizes[index].cap, remaining)
  for (let qty = 0; qty <= cap; qty++) {
    if (qty > 0) counts.set(index, qty)
    else counts.delete(index)
    enumerate(sizes, remaining - qty, counts, index + 1, onComplete)
  }
  counts.delete(index)
}

// skus: [{ productId, unitVolumeL, price, stock }, ...] — all belonging to one oil line (same
// familyKey), stock already scoped to whatever pool the caller wants to search (global or one
// shop's own). Returns null if nothing available reaches the required volume at all.
export function findOilKit(requiredVolumeLiters, skus) {
  const sizes = skus.filter((s) => s.stock > 0 && s.unitVolumeL > 0).map((s) => ({ ...s, cap: Math.min(s.stock, MAX_STOCK_PER_SIZE) }))
  if (!sizes.length) return null

  let best = null
  function consider(counts) {
    let volume = 0
    let price = 0
    let cans = 0
    const lines = []
    for (const [i, qty] of counts) {
      if (qty <= 0) continue
      const s = sizes[i]
      volume += s.unitVolumeL * qty
      price += s.price * qty
      cans += qty
      lines.push({ productId: s.productId, unitVolumeL: s.unitVolumeL, quantity: qty, unitPrice: s.price })
    }
    if (volume < requiredVolumeLiters) return
    const rank = [cans, price, volume] // fewest cans, then cheapest, then (tie) least excess
    if (!best || compareRank(rank, best.rank) < 0) {
      best = { rank, lines, totalVolumeL: Math.round(volume * 100) / 100, totalPrice: price, canCount: cans }
    }
  }

  for (let totalCans = 1; totalCans <= MAX_CANS; totalCans++) {
    enumerate(sizes, totalCans, new Map(), 0, consider)
    // A winner at this can-count can never be beaten by a HIGHER can-count (rank compares cans
    // first) — safe to stop once this level has produced at least one valid combo.
    if (best && best.canCount === totalCans) break
  }
  if (!best) return null
  return {
    lines: best.lines,
    canCount: best.canCount,
    totalVolumeL: best.totalVolumeL,
    excessVolumeL: Math.round((best.totalVolumeL - requiredVolumeLiters) * 100) / 100,
    totalPrice: best.totalPrice,
  }
}

// skusWithWarehouses: [{ productId, brand, title, unitVolumeL, price, warehouseStocks: [{
//   warehouseKey, warehouseName, shopId, stock }] }] — one entry per SKU (can size) of a single
// oil line, already filtered to just that line by the caller (see groupIntoFamilies below).
// customerShops: [{ shopId, name }] — the curated, customer-facing shop list (see
// server/src/warehouses.js), NOT every raw 1C warehouse.
export function planOilKit(requiredVolumeLiters, skusWithWarehouses, customerShops) {
  const globalSkus = skusWithWarehouses.map((s) => ({
    productId: s.productId,
    unitVolumeL: s.unitVolumeL,
    price: s.price,
    stock: s.warehouseStocks.reduce((sum, w) => sum + w.stock, 0),
  }))
  const globalKit = findOilKit(requiredVolumeLiters, globalSkus)

  const perShop = customerShops.map(({ shopId, name }) => {
    const shopSkus = skusWithWarehouses.map((s) => ({
      productId: s.productId,
      unitVolumeL: s.unitVolumeL,
      price: s.price,
      stock: s.warehouseStocks.filter((w) => w.shopId === shopId).reduce((sum, w) => sum + w.stock, 0),
    }))
    return { shopId, name, kit: findOilKit(requiredVolumeLiters, shopSkus) }
  })

  // Prefer the best-ranked kit among shops that can fulfil it alone (item 6) — only fall back to
  // the cross-shop combo when literally no single shop has enough on its own.
  const satisfiable = perShop.filter((p) => p.kit)
  satisfiable.sort((a, b) => {
    if (a.kit.canCount !== b.kit.canCount) return a.kit.canCount - b.kit.canCount
    return a.kit.totalPrice - b.kit.totalPrice
  })
  const singleShopBest = satisfiable[0] ?? null

  const recommended = singleShopBest?.kit ?? globalKit
  const singleShopSourceable = Boolean(singleShopBest)

  return {
    requiredVolumeL: requiredVolumeLiters,
    kit: recommended
      ? {
          ...recommended,
          singleShopSourceable,
          pickupShopId: singleShopBest?.shopId ?? null,
          pickupShopName: singleShopBest?.name ?? null,
        }
      : null,
    perShopFeasibility: perShop.map((p) => ({ shopId: p.shopId, name: p.name, canFulfill: Boolean(p.kit) })),
  }
}

// Groups a flat list of matched oil SKUs (rows already joined with product_oil_specs/brand/title)
// into per-oil-line buckets keyed by familyKey(), attaching each row's parsed can volume. Rows
// with no parseable volume are dropped (a kit can't be built from a can size we can't read).
export function groupIntoFamilies(rows) {
  const families = new Map()
  for (const row of rows) {
    const unitVolumeL = parseVolumeLiters(row.title)
    if (!unitVolumeL) continue
    const key = familyKey(row.brand, row.title)
    if (!families.has(key)) families.set(key, [])
    families.get(key).push({ ...row, unitVolumeL })
  }
  return families
}

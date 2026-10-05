// Which of 1C's ~670 real Catalog_Склады rows correspond to an actual walk-in shop a customer
// can pick up from — not invented, but a curated pointer into real 1C data (same pattern as
// import_1c_odata.mjs's own RETAIL_PRICE_TYPES). 1C's warehouse catalog mixes delivery vehicles
// ("HYUNDAI HD78 (Е289ВО35)"), supplier/consignment names, back-office rooms, and multiple
// sub-buckets per physical shop (main stock, retail floor, write-offs, service-bay zone, ...) —
// so this can't be derived by name-matching alone.
//
// Picked empirically 2026-09-01 by pulling the full Balance() register and ranking warehouse keys
// by total quantity + distinct SKU count, then choosing the one *retail-labeled* bucket per shop
// with real volume — e.g. "Ильюшина АВТОМАРКЕТ" (53k qty, 5431 SKUs), not "ГЛАВНЫЙ СКЛАД
// (Ильюшина)" (276k qty — clearly back-stock/distribution, not shelf stock a walk-in customer
// picks from). Two other warehouses showed up with real retail-shaped volume during that same
// pass — "Автомаркет (Школьный)" and "СЕВЕРНАЯ Автомаркет" — that aren't any of our three known
// `shops` rows; left unmapped rather than guessed. **Needs a real confirm-or-correct pass by
// someone who actually knows the 1C warehouse layout** — treat this as a first cut, not settled.
export const CUSTOMER_WAREHOUSES = {
  '8bef57c0-c35c-11e5-8505-00151753b84c': { shopId: 'sh1', name: 'Ильюшина АВТОМАРКЕТ' },
  '366f5e40-da58-11dd-9a43-00151753b84d': { shopId: 'sh3', name: 'Розница Гончарная' },
  '3c4e8de8-7aba-11e4-ba86-00151753b84c': { shopId: 'sh2', name: 'Автомаркет АВТОСЕРВИС (Можайского)' },
}

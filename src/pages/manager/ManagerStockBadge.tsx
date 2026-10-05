// Shared "🟢 В наличии — 12 шт." style badge — section 11. Only 3 real buckets exist in the data
// (products.stock, set by scripts/import_1c_odata.mjs from real 1С balance) — in_stock/low_stock/
// order — so this maps to those 3, not a 4th "🔴 нет в наличии" state nothing in the data
// actually represents (an 'order' item always has a 5-day delivery estimate, i.e. genuinely
// orderable, not permanently unavailable).
const STOCK_META: Record<string, { dot: string; label: string }> = {
  in_stock: { dot: '🟢', label: 'В наличии' },
  low_stock: { dot: '🟡', label: 'Мало' },
  order: { dot: '🔵', label: 'Под заказ' },
}

export function ManagerStockBadge({ stock, quantity }: { stock: string; quantity?: number | null }) {
  const meta = STOCK_META[stock] ?? { dot: '⚪', label: stock }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--a-text)]">
      <span>{meta.dot}</span>
      {meta.label}
      {typeof quantity === 'number' && quantity > 0 ? ` — ${quantity} шт.` : ''}
    </span>
  )
}

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { AInput, AButton } from '../../components/admin-ui'
import { Pagination } from '../../components/ui/Pagination'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { useAsync } from '../../hooks/useAsync'
import * as managerApi from '../../api/manager'
import { decodeVin } from '../../api/vehicles'
import { formatPrice } from '../../utils/format'
import { ManagerStockBadge } from './ManagerStockBadge'

const PAGE_SIZE = 24

export default function ManagerCatalogPage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [page, setPage] = useState(1)
  const [vinMode, setVinMode] = useState(params.get('vin') === '1')
  const [vin, setVin] = useState('')
  const [vinDecoding, setVinDecoding] = useState(false)
  const [vehicle, setVehicle] = useState<{ make: string; model?: string } | null>(null)
  const [vinError, setVinError] = useState('')

  const { data, loading } = useAsync(
    () => managerApi.getProducts({ q: q || undefined, vehicleMake: vehicle?.make, vehicleModel: vehicle?.model, page, pageSize: PAGE_SIZE }),
    [q, vehicle, page],
  )

  function runSearch() {
    setPage(1)
    setParams(q ? { q } : {})
  }

  async function runVinDecode() {
    if (vin.trim().length < 11) return
    setVinDecoding(true)
    setVinError('')
    try {
      const decoded = await decodeVin(vin.trim())
      if (!decoded?.make) {
        setVinError('Не удалось распознать VIN')
        setVehicle(null)
        return
      }
      setVehicle({ make: decoded.make, model: decoded.model })
      setPage(1)
    } finally {
      setVinDecoding(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-medium text-[var(--a-text)]">Каталог</h1>
        <div className="flex gap-2 rounded-full bg-[#F0F1F3] p-1 text-sm">
          <button
            onClick={() => setVinMode(false)}
            className={`rounded-full px-4 py-1.5 font-medium ${!vinMode ? 'bg-white shadow text-[var(--a-text)]' : 'text-[var(--a-text-muted)]'}`}
          >
            По товару
          </button>
          <button
            onClick={() => setVinMode(true)}
            className={`rounded-full px-4 py-1.5 font-medium ${vinMode ? 'bg-white shadow text-[var(--a-text)]' : 'text-[var(--a-text-muted)]'}`}
          >
            По автомобилю (VIN)
          </button>
        </div>
      </div>

      {vinMode ? (
        <div className="rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">VIN автомобиля</label>
              <div className="relative max-w-xs">
                <Icon name="vin" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
                <AInput
                  value={vin}
                  onChange={(e) => setVin(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && runVinDecode()}
                  placeholder="XWEPB812BJ0012345"
                  className="pl-9"
                />
              </div>
            </div>
            <AButton variant="primary" loading={vinDecoding} disabled={vin.trim().length < 11} onClick={runVinDecode}>
              Определить автомобиль
            </AButton>
            {vehicle && (
              <AButton
                onClick={() => {
                  setVehicle(null)
                  setVin('')
                }}
              >
                Сбросить
              </AButton>
            )}
          </div>
          {vinError && <p className="mt-2 text-sm text-red-600">{vinError}</p>}
          {vehicle && (
            <p className="mt-3 text-sm text-[var(--a-text)]">
              Автомобиль клиента: <b>{vehicle.make} {vehicle.model}</b> — ниже показаны запчасти с подтверждённой совместимостью.
            </p>
          )}
        </div>
      ) : (
        <div className="flex max-w-xl gap-2">
          <div className="relative flex-1">
            <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
            <AInput
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
              placeholder="Артикул, название, бренд, OEM…"
              className="pl-9"
            />
          </div>
          <AButton variant="primary" onClick={runSearch}>Найти</AButton>
        </div>
      )}

      {loading || !data ? (
        <p className="text-[var(--a-text-muted)]">Загрузка…</p>
      ) : data.items.length === 0 ? (
        <p className="rounded-xl border border-[var(--a-border)] py-12 text-center text-[var(--a-text-muted)]">Ничего не найдено</p>
      ) : (
        <>
          <p className="text-sm text-[var(--a-text-muted)]">Найдено: {data.total}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {data.items.map((p) => (
              <Link key={p.id} to={`/manager/products/${p.id}`} className="rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-3 hover:border-[var(--a-accent)]">
                <ImagePlaceholder seed={p.sku} src={p.images[0]} fallbackImage="/img/placeholders/product-no-photo.jpg" className="h-28 w-full rounded-lg" />
                <p className="mt-2 line-clamp-2 text-sm font-medium text-[var(--a-text)]">{p.title}</p>
                <p className="mt-0.5 text-xs text-[var(--a-text-muted)]">{p.brand} · {p.sku}</p>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="font-semibold text-[var(--a-text)]">{formatPrice(p.price)}</span>
                  <ManagerStockBadge stock={p.stock} />
                </div>
              </Link>
            ))}
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
        </>
      )}
    </div>
  )
}

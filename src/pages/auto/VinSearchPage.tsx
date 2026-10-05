import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Icon } from '../../components/ui/Icon'
import { vehiclesApi, productsApi } from '../../api'
import { ProductCard } from '../../components/features/ProductCard'
import type { Product } from '../../types'
import type { OilKitResult } from '../../api/vehicles'
import { formatPrice } from '../../utils/format'

// Временная тестовая страница — просто VIN -> распознанное авто, без формы добавления
// в гараж и без авторизации. Не привязана к навигации, доступна напрямую по /vin-search.
type Decoded = {
  make?: string
  model?: string
  year?: number
  engine?: string
  transmission?: string
  transmissionSpeeds?: number
  bodyType?: string
  trim?: string
  doors?: number
  driveType?: string
  plant?: string
  bodyCode?: string
  engineOptions?: { displacement?: string; power?: string; driveType?: string }[]
  partial?: boolean
  note?: string
  photo?: string | null
}

export default function VinSearchPage() {
  const [vin, setVin] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<Decoded | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [matchingProducts, setMatchingProducts] = useState<Product[] | null>(null)
  const [oilVolume, setOilVolume] = useState(4)
  const [oilKit, setOilKit] = useState<OilKitResult | null>(null)
  const [oilKitLoading, setOilKitLoading] = useState(false)

  async function loadOilKit(make: string, model: string | undefined, volume: number) {
    setOilKitLoading(true)
    try {
      setOilKit(await vehiclesApi.getOilKit({ make, model, volume }))
    } catch {
      setOilKit(null)
    } finally {
      setOilKitLoading(false)
    }
  }

  async function handleSearch() {
    if (vin.trim().length < 11) return
    setLoading(true)
    setResult(null)
    setNotFound(false)
    setPhoto(null)
    setMatchingProducts(null)
    setOilKit(null)
    try {
      const decoded = await vehiclesApi.decodeVin(vin.trim())
      if (decoded?.make) {
        setResult(decoded)
        if (decoded.photo) {
          // The backend already resolved a photo (RAVENOL's decoder gives a real vehicle photo
          // directly for a full match; the WMI-only partial fallback gives a marque photo) — use
          // it as-is rather than re-deriving one from make+model text, which for RAVENOL's own
          // model wording ("UNI-S (CS55 PLUS)") doesn't reliably re-match our fitment catalog's
          // title wording by string search.
          setPhoto(decoded.photo)
        } else if (decoded.model) {
          vehiclesApi.getModelPhoto(decoded.make, decoded.model).then(setPhoto)
        }
        // Fitment is marked by hand (see /admin/fitment) — no cross-reference database exists
        // for this catalog, so this stays empty until the owner marks matching products.
        productsApi
          .getProducts({ vehicleMake: decoded.make, vehicleModel: decoded.model, pageSize: 8 })
          .then((r) => setMatchingProducts(r.items))
        loadOilKit(decoded.make, decoded.model, oilVolume)
      } else {
        setNotFound(true)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="container-page py-8">
      <Link to="/" className="text-sm font-medium text-graphite-500 hover:text-graphite-950">
        ← На главную
      </Link>

      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Поиск авто по VIN</h1>
      <p className="mt-2 text-sm text-graphite-500">Тестовая страница. Введите VIN — покажем марку, модель, год и двигатель вашего авто.</p>

      <div className="mt-8 flex max-w-xl items-end gap-2">
        <Input
          label="VIN номер"
          placeholder="XWEPB812BJ0012345"
          value={vin}
          onChange={(e) => setVin(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          icon={<Icon name="vin" size={16} />}
          className="flex-1"
        />
        <Button onClick={handleSearch} loading={loading} disabled={vin.trim().length < 11}>
          Найти
        </Button>
      </div>

      {notFound && <p className="mt-6 max-w-xl text-sm text-red-600">Не удалось распознать этот VIN.</p>}

      {result && (
        <div className="mt-8 max-w-xl overflow-hidden rounded-2xl border border-graphite-200">
          <div className="h-48 w-full bg-graphite-100">
            {photo ? (
              <img src={photo} alt={`${result.make} ${result.model}`} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <img src="/img/brand/logo-mark.png" alt="Спорт-авто" className="h-16 w-auto opacity-40" />
              </div>
            )}
          </div>
          <div className="space-y-2 p-6">
            <h2 className="text-xl font-bold text-graphite-950">
              {result.make} {result.model}
            </h2>
            {result.partial && <p className="text-sm text-amber-600">{result.note}</p>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-graphite-500">Год выпуска</dt>
              <dd className="text-graphite-950">{result.year ?? '—'}</dd>
              {result.bodyType && (
                <>
                  <dt className="text-graphite-500">Тип кузова</dt>
                  <dd className="text-graphite-950">{result.bodyType}</dd>
                </>
              )}
              {result.trim && (
                <>
                  <dt className="text-graphite-500">Комплектация</dt>
                  <dd className="text-graphite-950">{result.trim}</dd>
                </>
              )}
              <dt className="text-graphite-500">Двигатель</dt>
              <dd className="text-graphite-950">{result.engine ?? '—'}</dd>
              <dt className="text-graphite-500">Коробка передач</dt>
              <dd className="text-graphite-950">
                {result.transmission ?? '—'}
                {result.transmissionSpeeds ? `, ${result.transmissionSpeeds}-ступ.` : ''}
              </dd>
              {result.driveType && (
                <>
                  <dt className="text-graphite-500">Привод</dt>
                  <dd className="text-graphite-950">{result.driveType}</dd>
                </>
              )}
              {result.doors && (
                <>
                  <dt className="text-graphite-500">Количество дверей</dt>
                  <dd className="text-graphite-950">{result.doors}</dd>
                </>
              )}
              {result.plant && (
                <>
                  <dt className="text-graphite-500">Место сборки</dt>
                  <dd className="text-graphite-950">{result.plant}</dd>
                </>
              )}
              {result.bodyCode && (
                <>
                  <dt className="text-graphite-500">Код кузова/платформы</dt>
                  <dd className="text-graphite-950">{result.bodyCode}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      )}

      {!!matchingProducts?.length && (
        <div className="mt-10">
          <h3 className="text-lg font-bold text-graphite-950">Подходящие товары</h3>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {matchingProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}

      {result && (
        <div className="mt-10 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-graphite-950">Подходящие масла</h3>
            <label className="flex items-center gap-2 text-sm text-graphite-600">
              Требуется, л
              <input
                type="number"
                min={0.5}
                step={0.1}
                value={oilVolume}
                onChange={(e) => setOilVolume(Number(e.target.value) || 0)}
                onBlur={() => result.make && loadOilKit(result.make, result.model, oilVolume)}
                className="w-20 rounded-lg border border-graphite-200 px-2 py-1 text-sm outline-none focus:border-graphite-950"
              />
            </label>
          </div>
          <p className="mt-1 text-xs text-graphite-400">
            Объём указан приблизительно — уточните по сервисной книжке или у мастера, при необходимости поправьте поле выше.
          </p>

          {oilKitLoading ? (
            <p className="mt-4 text-sm text-graphite-400">Подбираем…</p>
          ) : oilKit && (oilKit.recommended.length > 0 || oilKit.alternatives.length > 0) ? (
            <>
              <div className="mt-4 space-y-3">
                {oilKit.recommended.map((o, i) => (
                  <OilKitCard key={o.productUrl} rank={i + 1} option={o} />
                ))}
              </div>
              {oilKit.alternatives.length > 0 && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium text-graphite-600">
                    Ещё варианты без точного подтверждения допуска ({oilKit.alternatives.length})
                  </summary>
                  <div className="mt-3 space-y-3">
                    {oilKit.alternatives.map((o, i) => (
                      <OilKitCard key={o.productUrl} rank={i + 1} option={o} />
                    ))}
                  </div>
                </details>
              )}
            </>
          ) : (
            <p className="mt-4 text-sm text-graphite-400">Для этого автомобиля пока не отмечено ни одного подходящего масла.</p>
          )}
        </div>
      )}
    </div>
  )
}

function OilKitCard({ rank, option }: { rank: number; option: import('../../api/vehicles').OilKitOption }) {
  return (
    <div className="rounded-2xl border border-graphite-200 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-graphite-400">№{rank}</p>
          <h4 className="text-base font-bold text-graphite-950">
            {option.brand} {option.title}
          </h4>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-graphite-500">
            {option.sae && <span className="rounded-full bg-graphite-100 px-2 py-0.5 font-medium">{option.sae}</span>}
            {option.oemApprovals.map((a) => (
              <span key={a.id} className="rounded-full bg-green-50 px-2 py-0.5 font-medium text-green-700">
                {a.label} ✓
              </span>
            ))}
          </div>
          <p className={`mt-1.5 text-sm font-medium ${option.confidence === 'certain' ? 'text-green-700' : 'text-amber-600'}`}>
            {option.confidence === 'certain' ? 'Подходит вашему автомобилю' : 'Возможно подходит — уточните у мастера'}
          </p>
        </div>
        {option.image && <img src={option.image} alt={option.title} className="h-16 w-16 shrink-0 rounded-xl object-contain" />}
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <dt className="text-graphite-500">Нужно</dt>
        <dd className="text-graphite-950">{option.requiredVolumeL} л</dd>
        <dt className="text-graphite-500">Комплект</dt>
        <dd className="text-graphite-950">{option.lines.map((l) => `${l.quantity}×${l.unitVolumeL}л`).join(' + ')}</dd>
        <dt className="text-graphite-500">Итого</dt>
        <dd className="text-graphite-950">
          {option.packageVolumeL} л{option.excessVolumeL > 0 ? ` (остаток ${option.excessVolumeL} л)` : ''}
        </dd>
        <dt className="text-graphite-500">Стоимость</dt>
        <dd className="font-semibold text-graphite-950">{formatPrice(option.totalPrice)}</dd>
      </dl>

      <div className="mt-3 border-t border-graphite-100 pt-3">
        {option.singleShopSourceable ? (
          <p className="text-sm text-graphite-700">
            Можно забрать целиком в один визит: <span className="font-medium">{option.pickupShopName}</span>
          </p>
        ) : (
          <p className="text-sm text-amber-600">В одном магазине собрать комплект целиком нельзя — потребуется два визита или доставка</p>
        )}
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-graphite-500">
          {option.perShopFeasibility.map((s) => (
            <span key={s.shopId} className={s.canFulfill ? 'text-graphite-600' : 'text-graphite-300'}>
              {s.name} {s.canFulfill ? '✓' : '—'}
            </span>
          ))}
        </div>
      </div>

      <Link
        to={option.productUrl}
        className="mt-4 inline-flex items-center justify-center rounded-xl bg-graphite-950 px-4 py-2 text-sm font-medium text-white hover:bg-graphite-800"
      >
        Добавить комплект
      </Link>
    </div>
  )
}

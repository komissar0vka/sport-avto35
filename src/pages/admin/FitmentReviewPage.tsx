import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import type { FitmentSuggestion } from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import AdminLoginPage from './AdminLoginPage'

// Standalone page, deliberately outside /admin's sidebar/topbar chrome — just the review table,
// full screen. Still gated by the real admin session (the underlying API requires it either way,
// see admin.js requireMainAdmin) — a page with no auth at all would mean anyone on the internet
// could approve/reject rows that feed real product recommendations on the live site.
//
// Grouped by car (make), not by product — a reviewer thinks "for this car, which of our oils
// apply", not per-product. Fetches the whole confidence tier at once (pageSize=2000, see
// admin.js) rather than a flat paginated list, since grouping needs the full set.
function FitmentReviewContent() {
  const [confidence, setConfidence] = useState<'certain' | 'questionable'>('certain')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [busyGroup, setBusyGroup] = useState<string | null>(null)
  const pushToast = useToastStore((s) => s.push)

  // Filters on the oil's OWN characteristics (OEM code / SAE / ACEA / API) — purely narrows what's
  // shown, never touches fitment logic. "Покажи всё, что система признала подходящим по OEM и что
  // само имеет SAE 5W-30" is exactly the query this answers; SAE/ACEA/API are never compared
  // against a "required" value here (see the OilSpecs comment in api/admin.ts for why).
  const [filterOem, setFilterOem] = useState('')
  const [filterSae, setFilterSae] = useState('')
  const [filterAcea, setFilterAcea] = useState('')
  const [filterApi, setFilterApi] = useState('')
  const [filterSource, setFilterSource] = useState<'' | 'ravenol' | 'maslomarket'>('')

  const { data, loading, reload } = useAsync(() => adminApi.getFitmentSuggestions(confidence, 1), [confidence])

  const filterOptions = useMemo(() => {
    const oem = new Set<string>()
    const sae = new Set<string>()
    const acea = new Set<string>()
    const api = new Set<string>()
    for (const s of data?.items ?? []) {
      for (const c of s.matchedCodes) oem.add(c)
      if (s.specs.sae) sae.add(s.specs.sae)
      for (const a of s.specs.acea) acea.add(a)
      for (const a of s.specs.api) api.add(a)
    }
    return {
      oem: [...oem].sort(),
      sae: [...sae].sort(),
      acea: [...acea].sort(),
      api: [...api].sort(),
    }
  }, [data])

  const filtered = useMemo(() => {
    return (data?.items ?? []).filter((s) => {
      if (filterOem && !s.matchedCodes.includes(filterOem)) return false
      if (filterSae && s.specs.sae !== filterSae) return false
      if (filterAcea && !s.specs.acea.includes(filterAcea)) return false
      if (filterApi && !s.specs.api.includes(filterApi)) return false
      if (filterSource && s.source !== filterSource) return false
      return true
    })
  }, [data, filterOem, filterSae, filterAcea, filterApi, filterSource])

  const groups = useMemo(() => {
    const byMake = new Map<string, FitmentSuggestion[]>()
    for (const s of filtered) {
      if (!byMake.has(s.make)) byMake.set(s.make, [])
      byMake.get(s.make)!.push(s)
    }
    return [...byMake.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [filtered])

  async function handle(id: string, action: 'approve' | 'reject') {
    setBusyId(id)
    try {
      if (action === 'approve') await adminApi.approveFitmentSuggestion(id)
      else await adminApi.rejectFitmentSuggestion(id)
      reload()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось выполнить', 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function handleGroup(make: string, ids: string[], action: 'approve' | 'reject') {
    setBusyGroup(make)
    try {
      for (const id of ids) {
        if (action === 'approve') await adminApi.approveFitmentSuggestion(id)
        else await adminApi.rejectFitmentSuggestion(id)
      }
      reload()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось выполнить', 'error')
    } finally {
      setBusyGroup(null)
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-2xl font-bold text-graphite-950">Проверка совместимости</h1>
      <p className="mt-2 text-sm text-graphite-500">
        Два независимых источника, разная природа совпадения. <b>RAVENOL</b>: этой машине нужен допуск X, у товара есть допуск X —
        «Точные» это допуск конкретного производителя (VW/MB/BMW/Ford…), «Под вопросом» — только общие классы (ACEA/API), слабее.{' '}
        <b>maslomarket</b>: у машины есть реальный требуемый диапазон SAE/ACEA по конкретному двигателю — «Точные» это когда
        maslomarket называет точный код допуска (редко, в основном Ford), «Под вопросом» — совпадение по классу ACEA и марке вязкости
        SAE (это не догадка, а реальный диапазон производителя, но источник новый, поэтому только под вопросом). Подтверждение сразу
        показывает товар на сайте для этой марки; отклонение просто убирает предложение.
      </p>

      <div className="mt-5 flex gap-2">
        {(['certain', 'questionable'] as const).map((c) => (
          <button
            key={c}
            onClick={() => setConfidence(c)}
            className={`rounded-full px-4 py-2 text-sm font-medium ${confidence === c ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600'}`}
          >
            {c === 'certain' ? 'Точные' : 'Под вопросом'} {data && confidence === c ? `(${data.counts[c]})` : ''}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-graphite-400">Фильтр по характеристикам товара (не влияет на совместимость):</span>
        <select value={filterOem} onChange={(e) => setFilterOem(e.target.value)} className="rounded-lg border border-graphite-200 px-2 py-1">
          <option value="">OEM: любой</option>
          {filterOptions.oem.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={filterSae} onChange={(e) => setFilterSae(e.target.value)} className="rounded-lg border border-graphite-200 px-2 py-1">
          <option value="">SAE: любой</option>
          {filterOptions.sae.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={filterAcea} onChange={(e) => setFilterAcea(e.target.value)} className="rounded-lg border border-graphite-200 px-2 py-1">
          <option value="">ACEA: любой</option>
          {filterOptions.acea.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={filterApi} onChange={(e) => setFilterApi(e.target.value)} className="rounded-lg border border-graphite-200 px-2 py-1">
          <option value="">API: любой</option>
          {filterOptions.api.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={filterSource} onChange={(e) => setFilterSource(e.target.value as typeof filterSource)} className="rounded-lg border border-graphite-200 px-2 py-1">
          <option value="">Источник: любой</option>
          <option value="ravenol">RAVENOL</option>
          <option value="maslomarket">maslomarket</option>
        </select>
        {(filterOem || filterSae || filterAcea || filterApi || filterSource) && (
          <button
            onClick={() => {
              setFilterOem('')
              setFilterSae('')
              setFilterAcea('')
              setFilterApi('')
              setFilterSource('')
            }}
            className="text-graphite-400 underline"
          >
            Сбросить
          </button>
        )}
      </div>

      <div className="mt-6 space-y-8">
        {loading ? (
          <p className="py-8 text-center text-graphite-400">Загрузка…</p>
        ) : groups.length ? (
          groups.map(([make, items]) => (
            <div key={make}>
              <div className="flex items-center justify-between border-b border-graphite-200 pb-2">
                <h2 className="text-lg font-bold text-graphite-950">
                  {make} <span className="font-normal text-graphite-400">({items.length})</span>
                </h2>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    loading={busyGroup === make}
                    onClick={() => handleGroup(make, items.map((i) => i.id), 'approve')}
                  >
                    Подтвердить все
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={busyGroup === make}
                    onClick={() => handleGroup(make, items.map((i) => i.id), 'reject')}
                  >
                    Отклонить все
                  </Button>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {items.map((s) => {
                  const specChips = [
                    s.specs.sae ? `SAE ${s.specs.sae}` : null,
                    s.specs.acea.length ? `ACEA ${s.specs.acea.join('/')}` : null,
                    s.specs.api.length ? `API ${s.specs.api.join('/')}` : null,
                    s.specs.ilsac.length ? `ILSAC ${s.specs.ilsac.join('/')}` : null,
                    s.specs.jaso.length ? `JASO ${s.specs.jaso.join('/')}` : null,
                    ...s.specs.dexos,
                  ].filter((v): v is string => Boolean(v))

                  // matchedCodes is only the intersection — show what's left over on each side so
                  // a reviewer can see the full basis for the decision, not just the pass/fail.
                  const matchedSet = new Set(s.matchedCodes)
                  const extraOilApprovals = s.oilApprovals.filter((c) => !matchedSet.has(c))
                  const extraVehicleApprovals = s.vehicleApprovals.filter((c) => !matchedSet.has(c))

                  return (
                    <div key={s.id} className="flex items-start justify-between gap-4 rounded-xl border border-graphite-100 p-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <div className="text-sm font-medium text-graphite-950">{s.product.title}</div>
                          <span
                            className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-medium uppercase ${
                              s.source === 'ravenol' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'
                            }`}
                          >
                            {s.source}
                          </span>
                        </div>
                        <div className="text-xs text-graphite-400">{s.product.sku}</div>

                        <div className="mt-2">
                          <span className="text-[11px] font-medium uppercase tracking-wide text-graphite-400">
                            Совпало ({s.source === 'maslomarket' && s.confidence === 'questionable' ? 'класс ACEA + вязкость' : 'допуск OEM'})
                          </span>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {s.matchedCodes.map((c) => (
                              <span key={c} className="rounded bg-accent/10 px-1.5 py-0.5 text-xs font-medium text-accent">
                                ✓ {c}
                              </span>
                            ))}
                          </div>
                        </div>

                        {!!extraOilApprovals.length && (
                          <div className="mt-1.5">
                            <span className="text-[11px] text-graphite-400">Масло также имеет: </span>
                            <span className="text-xs text-graphite-500">{extraOilApprovals.join(', ')}</span>
                          </div>
                        )}

                        {!!extraVehicleApprovals.length && (
                          <div className="mt-1.5">
                            <span className="text-[11px] text-graphite-400">Марка также принимает: </span>
                            <span className="text-xs text-graphite-500">{extraVehicleApprovals.join(', ')}</span>
                          </div>
                        )}

                        {!!specChips.length && (
                          <div className="mt-2">
                            <span className="text-[11px] font-medium uppercase tracking-wide text-graphite-400">Характеристики товара</span>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              {specChips.map((c) => (
                                <span key={c} className="rounded bg-graphite-100 px-1.5 py-0.5 text-xs text-graphite-600">
                                  {c}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mt-2 text-xs text-graphite-400">
                          {s.confidence === 'certain' ? '🟢' : '🟡'} Совпадение: допуск OEM
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button size="sm" loading={busyId === s.id} onClick={() => handle(s.id, 'approve')}>
                          Подтвердить
                        </Button>
                        <Button size="sm" variant="outline" loading={busyId === s.id} onClick={() => handle(s.id, 'reject')}>
                          Отклонить
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        ) : (
          <p className="py-8 text-center text-graphite-400">Нет предложений в этой категории</p>
        )}
      </div>
    </div>
  )
}

export default function FitmentReviewPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const status = useAdminAuthStore((s) => s.status)
  const init = useAdminAuthStore((s) => s.init)

  useEffect(() => {
    if (status === 'idle') init()
  }, [status, init])

  if (status !== 'ready') return null
  if (!admin) return <AdminLoginPage redirectTo="/fitment-review" title="Проверка совместимости" />
  return <FitmentReviewContent />
}

import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { vehiclesApi } from '../../api'
import { useToastStore } from '../../store/useToastStore'
import type { FitmentProduct } from '../../api/admin'

function AddFitmentRow({ product, makes, onAdded }: { product: FitmentProduct; makes: string[]; onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [make, setMake] = useState('')
  const [model, setModel] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const pushToast = useToastStore((s) => s.push)

  useEffect(() => {
    if (!make) {
      setModels([])
      return
    }
    let cancelled = false
    vehiclesApi.getModels(make).then((list) => !cancelled && setModels(list))
    return () => {
      cancelled = true
    }
  }, [make])

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-lg border border-dashed border-graphite-300 px-2 py-1 text-xs text-graphite-500 hover:border-graphite-950 hover:text-graphite-950"
      >
        <Icon name="plus" size={12} /> Добавить
      </button>
    )
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <select
        value={make}
        onChange={(e) => {
          setMake(e.target.value)
          setModel('')
        }}
        className="h-8 rounded-lg border border-graphite-200 px-2 text-xs outline-none focus:border-graphite-950"
      >
        <option value="">Марка…</option>
        {makes.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
      <select
        value={model}
        onChange={(e) => setModel(e.target.value)}
        disabled={!make}
        className="h-8 rounded-lg border border-graphite-200 px-2 text-xs outline-none focus:border-graphite-950 disabled:opacity-50"
      >
        <option value="">Вся марка</option>
        {models.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
      <Button
        size="sm"
        loading={saving}
        disabled={!make}
        onClick={async () => {
          setSaving(true)
          try {
            await adminApi.addFitment(product.id, make, model || undefined)
            setOpen(false)
            setMake('')
            setModel('')
            onAdded()
          } catch (e) {
            pushToast(e instanceof Error ? e.message : 'Не удалось добавить', 'error')
          } finally {
            setSaving(false)
          }
        }}
      >
        ОК
      </Button>
      <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-graphite-100">
        <Icon name="close" size={14} />
      </button>
    </div>
  )
}

export default function AdminFitmentPage() {
  const [query, setQuery] = useState('')
  const [onlyUnmarked, setOnlyUnmarked] = useState(false)
  const [page, setPage] = useState(1)
  const pushToast = useToastStore((s) => s.push)

  const { data, loading, reload } = useAsync(() => adminApi.getFitmentList(query, page, onlyUnmarked), [query, page, onlyUnmarked])
  const { data: makes } = useAsync(() => vehiclesApi.getMakes(), [])

  async function handleRemove(id: string) {
    try {
      await adminApi.deleteFitment(id)
      reload()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось удалить', 'error')
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-graphite-950">Совместимость с авто</h1>
      <p className="mt-1 max-w-2xl text-sm text-graphite-500">
        Готовой базы кросс-совместимости для этого каталога нет ни у одного поставщика — отмечайте вручную, каким маркам/моделям
        подходит товар. Пустая модель = подходит всей марке.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          value={query}
          onChange={(e) => {
            setPage(1)
            setQuery(e.target.value)
          }}
          placeholder="Поиск по названию или артикулу…"
          className="h-11 w-full max-w-sm rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
        />
        <label className="flex items-center gap-2 text-sm text-graphite-600">
          <input
            type="checkbox"
            checked={onlyUnmarked}
            onChange={(e) => {
              setPage(1)
              setOnlyUnmarked(e.target.checked)
            }}
          />
          Только без совместимости
        </label>
        {data && <span className="text-sm text-graphite-400">Всего товаров: {data.total}</span>}
      </div>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-graphite-100">
        <table className="w-full text-left text-sm">
          <thead className="bg-graphite-50 text-graphite-500">
            <tr>
              <th className="px-4 py-3 font-medium">Товар</th>
              <th className="px-4 py-3 font-medium">Артикул</th>
              <th className="px-4 py-3 font-medium">Совместимость</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={3} className="px-4 py-8 text-center text-graphite-400">Загрузка…</td></tr>
            ) : data?.items.length ? (
              data.items.map((p) => (
                <tr key={p.id} className="border-t border-graphite-100 align-top">
                  <td className="max-w-xs px-4 py-3 font-medium text-graphite-950">{p.title}</td>
                  <td className="px-4 py-3 text-graphite-500">{p.sku}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {p.fitment.map((f) => (
                        <span
                          key={f.id}
                          className="inline-flex items-center gap-1 rounded-lg bg-graphite-100 px-2 py-1 text-xs text-graphite-700"
                        >
                          {f.make}{f.model ? ` ${f.model}` : ' (вся марка)'}
                          <button onClick={() => handleRemove(f.id)} className="text-graphite-400 hover:text-danger">
                            <Icon name="close" size={11} />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="mt-1.5">
                      <AddFitmentRow product={p} makes={makes ?? []} onAdded={reload} />
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={3} className="px-4 py-8 text-center text-graphite-400">Ничего не найдено</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > data.pageSize && (
        <div className="mt-4 flex items-center gap-3">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Назад</Button>
          <span className="text-sm text-graphite-500">Стр. {page} из {Math.ceil(data.total / data.pageSize)}</span>
          <Button size="sm" variant="outline" disabled={page >= Math.ceil(data.total / data.pageSize)} onClick={() => setPage((p) => p + 1)}>Далее</Button>
        </div>
      )}
    </div>
  )
}

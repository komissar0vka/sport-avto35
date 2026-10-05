import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { AButton, AInput } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import * as managerApi from '../../api/manager'
import type { ManagerCharacteristic, ManagerProductDetail } from '../../api/manager'
import { formatPrice } from '../../utils/format'
import { ManagerStockBadge } from './ManagerStockBadge'
import { RichTextEditor } from './RichTextEditor'

const TABS = [
  { key: 'main', label: 'Основные' },
  { key: 'photos', label: 'Фото' },
  { key: 'specs', label: 'Характеристики' },
  { key: 'fitment', label: 'Совместимость' },
  { key: 'oem', label: 'OEM' },
  { key: 'analogs', label: 'Аналоги' },
  { key: 'history', label: 'История' },
] as const
type TabKey = (typeof TABS)[number]['key']

// Draft shape = exactly the manual fields a manager can edit — see manager.js's
// EDITABLE_MANUAL_FIELDS, which is the actual enforcement point; this is just the client mirror.
interface Draft {
  description: string
  manufacturer: string
  country: string
  characteristics: ManagerCharacteristic[]
  manualOem: string[]
  managerNote: string
}

function draftFrom(p: ManagerProductDetail): Draft {
  return {
    description: p.manual.description,
    manufacturer: p.manual.manufacturer,
    country: p.manual.country,
    characteristics: p.manual.characteristics,
    manualOem: p.manual.manualOem,
    managerNote: p.manual.managerNote,
  }
}

export default function ManagerProductPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data: product, loading, reload } = useAsync(() => managerApi.getProduct(id), [id])
  const [tab, setTab] = useState<TabKey>('main')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (product) setDraft(draftFrom(product))
  }, [product])

  const dirty = product && draft ? JSON.stringify(draft) !== JSON.stringify(draftFrom(product)) : false

  // "У вас есть несохранённые изменения. Покинуть страницу?" — section 21. Covers a real page
  // unload/refresh/close; in-app link clicks (Каталог, back) are guarded individually below with
  // the same confirm(), since React Router navigation doesn't fire beforeunload.
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!dirty) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  function guardedNavigate(to: string) {
    if (dirty && !window.confirm('У вас есть несохранённые изменения.\nПокинуть страницу?')) return
    navigate(to)
  }

  async function save(andContinue: boolean) {
    if (!draft) return
    setSaving(true)
    try {
      await managerApi.updateProductManualData(id, draft)
      await reload()
      if (!andContinue) navigate('/manager/catalog')
    } finally {
      setSaving(false)
    }
  }

  function discard() {
    if (product) setDraft(draftFrom(product))
  }

  if (loading || !product || !draft) {
    return <p className="text-[var(--a-text-muted)]">Загрузка…</p>
  }

  return (
    <div className="space-y-4">
      <button onClick={() => guardedNavigate('/manager/catalog')} className="flex items-center gap-1.5 text-sm font-medium text-[var(--a-text-secondary)] hover:text-[var(--a-text)]">
        <Icon name="chevronLeft" size={16} /> Каталог
      </button>

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="w-full lg:w-64 lg:shrink-0">
          <PhotoGallery product={product} onChanged={reload} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-[var(--a-text)]">{product.title}</h1>
              <p className="mt-1 text-sm text-[var(--a-text-secondary)]">{product.brand} · Артикул: {product.sku}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <span className="text-2xl font-bold text-[var(--a-text)]">{formatPrice(product.price)}</span>
            <ManagerStockBadge stock={product.stock} quantity={product.stockQuantity} />
          </div>

          <div className="mt-5 flex gap-1 overflow-x-auto border-b border-[var(--a-border)]">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium ${
                  tab === t.key ? 'border-[var(--a-accent)] text-[var(--a-accent)]' : 'border-transparent text-[var(--a-text-secondary)] hover:text-[var(--a-text)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="mt-5">
            {tab === 'main' && <MainTab product={product} draft={draft} setDraft={setDraft} />}
            {tab === 'photos' && <PhotoGallery product={product} onChanged={reload} full />}
            {tab === 'specs' && <SpecsTab draft={draft} setDraft={setDraft} />}
            {tab === 'fitment' && <FitmentTab product={product} onChanged={reload} />}
            {tab === 'oem' && <OemTab draft={draft} setDraft={setDraft} />}
            {tab === 'analogs' && <AnalogsTab product={product} />}
            {tab === 'history' && <HistoryTab productId={id} />}
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-4 mt-6 flex items-center justify-between gap-3 border-t border-[var(--a-border)] bg-[var(--a-surface)] px-4 py-3 sm:-mx-6 sm:px-6">
        <span className="text-xs text-[var(--a-text-muted)]">
          {dirty ? 'Есть несохранённые изменения' : product.manual.updatedBy ? `Изменено менеджером ${product.manual.updatedBy}` : 'Изменений не было'}
        </span>
        <div className="flex gap-2">
          <AButton disabled={!dirty || saving} onClick={discard}>Отменить изменения</AButton>
          <AButton loading={saving} disabled={!dirty} onClick={() => save(true)}>Сохранить и продолжить</AButton>
          <AButton variant="primary" loading={saving} disabled={!dirty} onClick={() => save(false)}>Сохранить</AButton>
        </div>
      </div>
    </div>
  )
}

// ---- Основные ----

function Field1C({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-2 text-sm text-[var(--a-text)]">
        {value}
        <span className="rounded-full bg-[#F0F1F3] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--a-text-muted)]">Источник: 1С</span>
      </dd>
    </div>
  )
}

function MainTab({ product, draft, setDraft }: { product: ManagerProductDetail; draft: Draft; setDraft: (d: Draft) => void }) {
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field1C label="Название" value={product.title} />
        <Field1C label="Бренд" value={product.brand} />
        <Field1C label="Артикул" value={product.sku} />
        <Field1C label="Категория" value={product.categorySlug} />
        <Field1C label="Цена" value={formatPrice(product.price)} />
      </dl>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">Производитель</label>
          <AInput value={draft.manufacturer} onChange={(e) => setDraft({ ...draft, manufacturer: e.target.value })} placeholder="Не указан менеджером" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">Страна производства</label>
          <AInput value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} placeholder="Не указана менеджером" />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">Описание</label>
        <RichTextEditor value={draft.description} onChange={(html) => setDraft({ ...draft, description: html })} />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">
          Комментарий менеджера <span className="normal-case text-[var(--a-text-muted)]">(не показывается клиенту)</span>
        </label>
        <textarea
          value={draft.managerNote}
          onChange={(e) => setDraft({ ...draft, managerNote: e.target.value })}
          rows={3}
          placeholder="Например: проверено по VIN, подходит на двигатель CFFB"
          className="w-full rounded-lg border border-[var(--a-border)] px-3 py-2 text-sm text-[var(--a-text)] outline-none focus:border-[var(--a-text-muted)]"
        />
      </div>
    </div>
  )
}

// ---- Характеристики ----

function SpecsTab({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const [param, setParam] = useState('')
  const [value, setValue] = useState('')

  function add() {
    if (!param.trim() || !value.trim()) return
    setDraft({ ...draft, characteristics: [...draft.characteristics, { param: param.trim(), value: value.trim() }] })
    setParam('')
    setValue('')
  }
  function remove(i: number) {
    setDraft({ ...draft, characteristics: draft.characteristics.filter((_, idx) => idx !== i) })
  }
  function move(i: number, dir: -1 | 1) {
    const next = [...draft.characteristics]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setDraft({ ...draft, characteristics: next })
  }

  return (
    <div className="max-w-2xl space-y-4">
      {draft.characteristics.length === 0 ? (
        <p className="text-sm text-[var(--a-text-muted)]">Характеристики ещё не заполнены</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--a-border)] text-left text-xs uppercase tracking-wide text-[var(--a-text-muted)]">
              <th className="py-2 font-medium">Параметр</th>
              <th className="py-2 font-medium">Значение</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {draft.characteristics.map((c, i) => (
              <tr key={i} className="border-b border-[var(--a-border-light)]">
                <td className="py-2 pr-3 text-[var(--a-text)]">{c.param}</td>
                <td className="py-2 pr-3 text-[var(--a-text)]">{c.value}</td>
                <td className="py-2 text-right">
                  <div className="flex justify-end gap-1">
                    <button onClick={() => move(i, -1)} className="rounded p-1 text-[var(--a-text-muted)] hover:text-[var(--a-text)]"><Icon name="chevronLeft" size={13} className="rotate-90" /></button>
                    <button onClick={() => move(i, 1)} className="rounded p-1 text-[var(--a-text-muted)] hover:text-[var(--a-text)]"><Icon name="chevronRight" size={13} className="rotate-90" /></button>
                    <button onClick={() => remove(i)} className="rounded p-1 text-[var(--a-text-muted)] hover:text-red-600"><Icon name="trash" size={13} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Параметр</label>
          <AInput value={param} onChange={(e) => setParam(e.target.value)} placeholder="Высота" className="w-40" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Значение</label>
          <AInput value={value} onChange={(e) => setValue(e.target.value)} placeholder="120 мм" className="w-40" />
        </div>
        <AButton onClick={add}>+ Добавить</AButton>
      </div>
    </div>
  )
}

// ---- OEM ----

function OemTab({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const [code, setCode] = useState('')
  function add() {
    if (!code.trim() || draft.manualOem.includes(code.trim())) return
    setDraft({ ...draft, manualOem: [...draft.manualOem, code.trim()] })
    setCode('')
  }
  function remove(c: string) {
    setDraft({ ...draft, manualOem: draft.manualOem.filter((x) => x !== c) })
  }
  return (
    <div className="max-w-md space-y-3">
      {draft.manualOem.length === 0 ? (
        <p className="text-sm text-[var(--a-text-muted)]">OEM-номера ещё не добавлены</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {draft.manualOem.map((c) => (
            <span key={c} className="flex items-center gap-1.5 rounded-full bg-[#F0F1F3] px-3 py-1 text-sm text-[var(--a-text)]">
              {c}
              <button onClick={() => remove(c)} className="text-[var(--a-text-muted)] hover:text-red-600"><Icon name="close" size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <AInput value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="03L115562" className="flex-1" />
        <AButton onClick={add}>+ Добавить OEM</AButton>
      </div>
    </div>
  )
}

// ---- Совместимость ----

const CONFIDENCE_META = {
  certain: { dot: '🟢', label: 'Подтверждено' },
  questionable: { dot: '🟡', label: 'Требует проверки' },
}

function FitmentTab({ product, onChanged }: { product: ManagerProductDetail; onChanged: () => void }) {
  const [make, setMake] = useState('')
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)

  async function add() {
    if (!make.trim()) return
    setBusy(true)
    try {
      await managerApi.addFitment(product.id, make.trim(), model.trim() || undefined)
      setMake('')
      setModel('')
      await onChanged()
    } finally {
      setBusy(false)
    }
  }
  async function remove(fitmentId: string) {
    await managerApi.removeFitment(product.id, fitmentId)
    await onChanged()
  }

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h3 className="mb-2 text-sm font-semibold text-[var(--a-text)]">Подходит на:</h3>
        {product.fitment.length === 0 ? (
          <p className="text-sm text-[var(--a-text-muted)]">Совместимость ещё не отмечена</p>
        ) : (
          <div className="space-y-1.5">
            {product.fitment.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-lg border border-[var(--a-border)] px-3 py-2 text-sm">
                <span className="text-[var(--a-text)]">
                  {CONFIDENCE_META[f.confidence].dot} {f.make} {f.model}
                  <span className="ml-2 text-xs text-[var(--a-text-muted)]">{CONFIDENCE_META[f.confidence].label}</span>
                </span>
                <button onClick={() => remove(f.id)} className="text-[var(--a-text-muted)] hover:text-red-600"><Icon name="trash" size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2 border-t border-[var(--a-border-light)] pt-4">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Марка</label>
          <AInput value={make} onChange={(e) => setMake(e.target.value)} placeholder="Volkswagen" className="w-40" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Модель (необязательно)</label>
          <AInput value={model} onChange={(e) => setModel(e.target.value)} placeholder="Passat B8" className="w-40" />
        </div>
        <AButton loading={busy} onClick={add}>+ Добавить автомобиль</AButton>
      </div>
    </div>
  )
}

// ---- Аналоги ----

function AnalogsTab({ product }: { product: ManagerProductDetail }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<managerApi.ManagerProductSummary[]>([])
  const [linking, setLinking] = useState(false)

  async function search() {
    if (!q.trim()) return
    const r = await managerApi.getProducts({ q: q.trim(), pageSize: 8 })
    setResults(r.items.filter((p) => p.id !== product.id))
  }

  async function link(analogId: string) {
    setLinking(true)
    try {
      const ids = [...product.manual.manualAnalogIds, analogId]
      await managerApi.updateProductManualData(product.id, { manualAnalogIds: ids })
      window.location.reload() // simplest reliable refresh — analogs are cross-product state
    } finally {
      setLinking(false)
    }
  }
  async function unlink(analogId: string) {
    const ids = product.manual.manualAnalogIds.filter((x) => x !== analogId)
    await managerApi.updateProductManualData(product.id, { manualAnalogIds: ids })
    window.location.reload()
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h3 className="mb-2 text-sm font-semibold text-[var(--a-text)]">Аналоги товара</h3>
        {product.analogs.length === 0 ? (
          <p className="text-sm text-[var(--a-text-muted)]">Аналоги ещё не связаны</p>
        ) : (
          <div className="space-y-1.5">
            {product.analogs.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-lg border border-[var(--a-border)] px-3 py-2 text-sm">
                <Link to={`/manager/products/${a.id}`} className="text-[var(--a-text)] hover:text-[var(--a-accent)]">
                  {a.brand} · {a.sku} — {a.title}
                </Link>
                <span className="flex items-center gap-3">
                  <span className="font-medium">{formatPrice(a.price)}</span>
                  <ManagerStockBadge stock={a.stock} />
                  <button onClick={() => unlink(a.id)} className="text-[var(--a-text-muted)] hover:text-red-600"><Icon name="trash" size={14} /></button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-[var(--a-border-light)] pt-4">
        <p className="mb-2 text-sm text-[var(--a-text-secondary)]">Этот товар является аналогом — найдите и свяжите:</p>
        <div className="flex gap-2">
          <AInput value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Артикул или название" className="max-w-xs" />
          <AButton onClick={search}>Найти</AButton>
        </div>
        {results.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {results.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg border border-[var(--a-border-light)] px-3 py-2 text-sm">
                <span>{r.brand} · {r.sku} — {r.title}</span>
                <AButton loading={linking} onClick={() => link(r.id)}>Связать</AButton>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- История ----

const ACTION_LABELS: Record<string, string> = {
  field_updated: 'Изменено поле',
  images_added: 'Добавлены фото',
  image_removed: 'Удалено фото',
  image_set_primary: 'Выбрано главное фото',
  fitment_added: 'Добавлена совместимость',
  fitment_removed: 'Удалена совместимость',
}

function HistoryTab({ productId }: { productId: string }) {
  const { data, loading } = useAsync(() => managerApi.getProductHistory(productId), [productId])
  if (loading) return <p className="text-sm text-[var(--a-text-muted)]">Загрузка…</p>
  if (!data?.length) return <p className="text-sm text-[var(--a-text-muted)]">Изменений ещё не было</p>
  return (
    <div className="max-w-2xl space-y-3">
      {data.map((h) => (
        <div key={h.id} className="border-b border-[var(--a-border-light)] pb-2">
          <p className="text-xs text-[var(--a-text-muted)]">{new Date(h.createdAt).toLocaleString('ru-RU')}</p>
          <p className="text-sm text-[var(--a-text)]">
            <b>{h.userName}</b> — {ACTION_LABELS[h.action] ?? h.action}
            {h.field ? `: ${h.field}` : ''}
          </p>
        </div>
      ))}
    </div>
  )
}

// ---- Photos (also used standalone as the left gallery, and full-size inside the Фото tab) ----

function PhotoGallery({ product, onChanged, full }: { product: ManagerProductDetail; onChanged: () => Promise<void> | void; full?: boolean }) {
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const main = product.images.find((i) => i.isPrimary) ?? product.images[0]

  const upload = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => /^image\/(png|jpe?g|webp)$/.test(f.type))
      if (!list.length) return
      setUploading(true)
      try {
        await managerApi.uploadProductImages(product.id, list)
        await onChanged()
      } finally {
        setUploading(false)
      }
    },
    [product.id, onChanged],
  )

  async function setPrimary(imageId: string) {
    await managerApi.setPrimaryImage(product.id, imageId)
    await onChanged()
  }
  async function remove(imageId: string) {
    if (!window.confirm('Удалить фотографию?')) return
    await managerApi.deleteProductImage(product.id, imageId)
    await onChanged()
  }

  return (
    <div className="space-y-3">
      <div className="aspect-square w-full overflow-hidden rounded-xl border border-[var(--a-border)] bg-[#FAFAFA]">
        {main ? (
          <img src={main.url} alt={product.title} className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--a-text-muted)]">
            <Icon name="bag" size={32} />
          </div>
        )}
      </div>

      {product.images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {product.images.map((img) => (
            <div key={img.id} className={`group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 ${img.isPrimary ? 'border-[var(--a-accent)]' : 'border-[var(--a-border)]'}`}>
              <img src={img.url} alt="" className="h-full w-full object-cover" />
              <div className="absolute inset-0 hidden items-center justify-center gap-1 bg-black/50 group-hover:flex">
                {!img.isPrimary && (
                  <button title="Сделать главным" onClick={() => setPrimary(img.id)} className="rounded bg-white/90 p-1 text-[var(--a-text)]">
                    <Icon name="star" size={12} />
                  </button>
                )}
                <button title="Удалить" onClick={() => remove(img.id)} className="rounded bg-white/90 p-1 text-red-600">
                  <Icon name="trash" size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer.files.length) upload(e.dataTransfer.files)
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center text-xs ${
          dragOver ? 'border-[var(--a-accent)] bg-[var(--a-accent-light)]' : 'border-[var(--a-border)] text-[var(--a-text-muted)]'
        }`}
      >
        <Icon name="download" size={18} className="text-[var(--a-text-muted)]" />
        Перетащите изображения сюда
        <AButton loading={uploading} onClick={() => fileInput.current?.click()}>+ Добавить фотографии</AButton>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => e.target.files && upload(e.target.files)}
        />
        {!full && <span>JPG, PNG, WEBP</span>}
      </div>
    </div>
  )
}

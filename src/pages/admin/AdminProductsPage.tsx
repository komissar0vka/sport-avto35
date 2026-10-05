import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice, stockLabel } from '../../utils/format'
import type { AdminProduct } from '../../api/admin'
import type { Product } from '../../types'

const STOCK_OPTIONS: Product['stock'][] = ['in_stock', 'low_stock', 'order', 'out_of_stock']

function ProductForm({
  initial,
  categories,
  onCancel,
  onSave,
}: {
  initial: Partial<Product> | null
  categories: { slug: string; title: string }[]
  onCancel: () => void
  onSave: (patch: Partial<Product>) => Promise<void>
}) {
  const [form, setForm] = useState<Partial<Product>>(
    initial ?? { title: '', sku: '', brand: '', categorySlug: categories[0]?.slug, price: 0, stock: 'in_stock', description: '' },
  )
  const [saving, setSaving] = useState(false)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6">
        <h3 className="text-lg font-bold text-graphite-950">{initial ? 'Редактировать товар' : 'Новый товар'}</h3>
        <div className="mt-5 space-y-3">
          <input
            value={form.title ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="Название"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              value={form.sku ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
              placeholder="Артикул"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
            <input
              value={form.brand ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
              placeholder="Бренд"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
          </div>
          <select
            value={form.categorySlug ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, categorySlug: e.target.value }))}
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          >
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>{c.title}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              value={form.price ?? 0}
              onChange={(e) => setForm((f) => ({ ...f, price: Number(e.target.value) }))}
              placeholder="Цена"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
            <select
              value={form.stock ?? 'in_stock'}
              onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value as Product['stock'] }))}
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            >
              {STOCK_OPTIONS.map((s) => (
                <option key={s} value={s}>{stockLabel[s]}</option>
              ))}
            </select>
          </div>
          <textarea
            value={form.description ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Описание"
            rows={3}
            className="w-full rounded-xl border border-graphite-200 px-4 py-2.5 text-[15px] outline-none focus:border-graphite-950"
          />
          <div className="flex items-center gap-3">
            <input
              value={form.images?.[0] ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, images: e.target.value ? [e.target.value] : [] }))}
              placeholder="Ссылка на фото товара (URL)"
              className="h-11 flex-1 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
            {form.images?.[0] && (
              <img src={form.images[0]} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-graphite-200 object-cover" />
            )}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="ghost" onClick={onCancel}>Отмена</Button>
          <Button
            loading={saving}
            onClick={async () => {
              setSaving(true)
              try {
                await onSave(form)
              } finally {
                setSaving(false)
              }
            }}
          >
            Сохранить
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function AdminProductsPage() {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<AdminProduct | 'new' | null>(null)

  const { data, loading, reload } = useAsync(() => adminApi.getProducts(query, page), [query, page])
  const { data: categories } = useAsync(() => adminApi.getCategories(), [])
  const pushToast = useToastStore((s) => s.push)

  async function handleDelete(id: string) {
    if (!confirm('Удалить товар безвозвратно?')) return
    try {
      await adminApi.deleteProduct(id)
      reload()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось удалить товар', 'error')
    }
  }

  async function handleSave(patch: Partial<Product>) {
    try {
      if (editing === 'new') {
        await adminApi.createProduct(patch)
      } else if (editing) {
        await adminApi.updateProduct(editing.id, patch)
      }
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось сохранить товар', 'error')
      return
    }
    setEditing(null)
    reload()
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-graphite-950">Товары</h1>
        <Button size="sm" icon={<Icon name="plus" size={15} />} onClick={() => setEditing('new')}>
          Добавить товар
        </Button>
      </div>

      <input
        value={query}
        onChange={(e) => {
          setPage(1)
          setQuery(e.target.value)
        }}
        placeholder="Поиск по названию или артикулу…"
        className="mt-4 h-11 w-full max-w-sm rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
      />

      <div className="mt-5 overflow-x-auto rounded-2xl border border-graphite-100">
        <table className="w-full text-left text-sm">
          <thead className="bg-graphite-50 text-graphite-500">
            <tr>
              <th className="px-4 py-3 font-medium">Товар</th>
              <th className="px-4 py-3 font-medium">Артикул</th>
              <th className="px-4 py-3 font-medium">Цена</th>
              <th className="px-4 py-3 font-medium">Наличие</th>
              <th className="px-4 py-3 font-medium">Источник</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-graphite-400">Загрузка…</td></tr>
            ) : data?.items.length ? (
              data.items.map((p) => (
                <tr key={p.id} className="border-t border-graphite-100">
                  <td className="max-w-xs truncate px-4 py-3 font-medium text-graphite-950">{p.title}</td>
                  <td className="px-4 py-3 text-graphite-500">{p.sku}</td>
                  <td className="px-4 py-3 text-graphite-950">{formatPrice(p.price)}</td>
                  <td className="px-4 py-3">
                    <Badge variant={p.stock === 'in_stock' ? 'success' : p.stock === 'out_of_stock' ? 'danger' : 'warning'}>
                      {stockLabel[p.stock]}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-graphite-400">{p.source === '1c' ? '1С' : 'Вручную'}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setEditing(p)} className="rounded-lg px-2 py-1 text-graphite-500 hover:bg-graphite-100 hover:text-graphite-950">
                        Изменить
                      </button>
                      <button onClick={() => handleDelete(p.id)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-graphite-400">Ничего не найдено</td></tr>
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

      {editing && categories && (
        <ProductForm
          initial={editing === 'new' ? null : editing}
          categories={categories}
          onCancel={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
    </div>
  )
}

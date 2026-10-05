import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { formatDate } from '../../utils/format'
import type { Article, Offer } from '../../types'

const OFFER_TYPES: Offer['type'][] = ['product', 'service', 'seasonal', 'personal']
const OFFER_TYPE_LABEL: Record<Offer['type'], string> = {
  product: 'Товары', service: 'Сервис', seasonal: 'Сезонное', personal: 'Персональное',
}

function ArticleForm({
  initial,
  onCancel,
  onSave,
}: {
  initial: Partial<Article> | null
  onCancel: () => void
  onSave: (patch: Partial<Article>) => Promise<void>
}) {
  const [form, setForm] = useState<Partial<Article>>(
    initial ?? { slug: '', title: '', excerpt: '', category: '', content: '', date: new Date().toISOString().slice(0, 10) },
  )
  const [saving, setSaving] = useState(false)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6">
        <h3 className="text-lg font-bold text-graphite-950">{initial ? 'Редактировать статью' : 'Новая статья'}</h3>
        <div className="mt-5 max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <input
            value={form.title ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="Заголовок"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              value={form.slug ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              placeholder="URL (slug)"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
            <input
              value={form.category ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              placeholder="Категория (oils, parts, to…)"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
          </div>
          <input
            type="date"
            value={form.date ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <textarea
            value={form.excerpt ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, excerpt: e.target.value }))}
            placeholder="Краткое описание"
            rows={2}
            className="w-full rounded-xl border border-graphite-200 px-4 py-2.5 text-[15px] outline-none focus:border-graphite-950"
          />
          <textarea
            value={form.content ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
            placeholder="Текст статьи"
            rows={6}
            className="w-full rounded-xl border border-graphite-200 px-4 py-2.5 text-[15px] outline-none focus:border-graphite-950"
          />
          <input
            value={form.relatedServiceSlug ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, relatedServiceSlug: e.target.value || undefined }))}
            placeholder="Связанная услуга (slug, необязательно)"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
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

function OfferForm({
  initial,
  onCancel,
  onSave,
}: {
  initial: Partial<Offer> | null
  onCancel: () => void
  onSave: (patch: Partial<Offer>) => Promise<void>
}) {
  const [form, setForm] = useState<Partial<Offer>>(
    initial ?? { title: '', description: '', type: 'seasonal', discount: '', validUntil: '' },
  )
  const [saving, setSaving] = useState(false)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6">
        <h3 className="text-lg font-bold text-graphite-950">{initial ? 'Редактировать акцию' : 'Новая акция'}</h3>
        <div className="mt-5 space-y-3">
          <input
            value={form.title ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="Заголовок"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <textarea
            value={form.description ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Описание"
            rows={3}
            className="w-full rounded-xl border border-graphite-200 px-4 py-2.5 text-[15px] outline-none focus:border-graphite-950"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={form.type ?? 'seasonal'}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as Offer['type'] }))}
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            >
              {OFFER_TYPES.map((t) => (
                <option key={t} value={t}>{OFFER_TYPE_LABEL[t]}</option>
              ))}
            </select>
            <input
              value={form.discount ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, discount: e.target.value }))}
              placeholder="Скидка (-15%, Бесплатно…)"
              className="h-11 rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
          </div>
          <input
            type="date"
            value={form.validUntil ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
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

export default function AdminContentPage() {
  const { data: articles, loading: articlesLoading, reload: reloadArticles } = useAsync(() => adminApi.getArticles(), [])
  const { data: offers, loading: offersLoading, reload: reloadOffers } = useAsync(() => adminApi.getOffers(), [])
  const [editingArticle, setEditingArticle] = useState<Article | 'new' | null>(null)
  const [editingOffer, setEditingOffer] = useState<Offer | 'new' | null>(null)
  const pushToast = useToastStore((s) => s.push)

  async function saveArticle(patch: Partial<Article>) {
    try {
      if (editingArticle === 'new') await adminApi.createArticle(patch)
      else if (editingArticle) await adminApi.updateArticle(editingArticle.id, patch)
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось сохранить статью', 'error')
      return
    }
    setEditingArticle(null)
    reloadArticles()
  }

  async function deleteArticle(id: string) {
    if (!confirm('Удалить статью безвозвратно?')) return
    try {
      await adminApi.deleteArticle(id)
      reloadArticles()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось удалить статью', 'error')
    }
  }

  async function saveOffer(patch: Partial<Offer>) {
    try {
      if (editingOffer === 'new') await adminApi.createOffer(patch)
      else if (editingOffer) await adminApi.updateOffer(editingOffer.id, patch)
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось сохранить акцию', 'error')
      return
    }
    setEditingOffer(null)
    reloadOffers()
  }

  async function deleteOffer(id: string) {
    if (!confirm('Удалить акцию безвозвратно?')) return
    try {
      await adminApi.deleteOffer(id)
      reloadOffers()
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Не удалось удалить акцию', 'error')
    }
  }

  return (
    <div className="space-y-10">
      <div>
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-graphite-950">Статьи блога</h1>
          <Button size="sm" icon={<Icon name="plus" size={15} />} onClick={() => setEditingArticle('new')}>
            Добавить статью
          </Button>
        </div>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-graphite-100">
          <table className="w-full text-left text-sm">
            <thead className="bg-graphite-50 text-graphite-500">
              <tr>
                <th className="px-4 py-3 font-medium">Заголовок</th>
                <th className="px-4 py-3 font-medium">Категория</th>
                <th className="px-4 py-3 font-medium">Дата</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {articlesLoading ? (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-graphite-400">Загрузка…</td></tr>
              ) : articles?.length ? (
                articles.map((a) => (
                  <tr key={a.id} className="border-t border-graphite-100">
                    <td className="max-w-sm truncate px-4 py-3 font-medium text-graphite-950">{a.title}</td>
                    <td className="px-4 py-3 text-graphite-500">{a.category}</td>
                    <td className="px-4 py-3 text-graphite-400">{formatDate(a.date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditingArticle(a)} className="rounded-lg px-2 py-1 text-graphite-500 hover:bg-graphite-100 hover:text-graphite-950">
                          Изменить
                        </button>
                        <button onClick={() => deleteArticle(a.id)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-graphite-400">Пока нет статей</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-graphite-950">Акции</h1>
          <Button size="sm" icon={<Icon name="plus" size={15} />} onClick={() => setEditingOffer('new')}>
            Добавить акцию
          </Button>
        </div>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-graphite-100">
          <table className="w-full text-left text-sm">
            <thead className="bg-graphite-50 text-graphite-500">
              <tr>
                <th className="px-4 py-3 font-medium">Заголовок</th>
                <th className="px-4 py-3 font-medium">Тип</th>
                <th className="px-4 py-3 font-medium">Скидка</th>
                <th className="px-4 py-3 font-medium">Действует до</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {offersLoading ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-graphite-400">Загрузка…</td></tr>
              ) : offers?.length ? (
                offers.map((o) => (
                  <tr key={o.id} className="border-t border-graphite-100">
                    <td className="max-w-sm truncate px-4 py-3 font-medium text-graphite-950">{o.title}</td>
                    <td className="px-4 py-3 text-graphite-500">{OFFER_TYPE_LABEL[o.type]}</td>
                    <td className="px-4 py-3 text-graphite-950">{o.discount}</td>
                    <td className="px-4 py-3 text-graphite-400">{o.validUntil ? formatDate(o.validUntil) : '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditingOffer(o)} className="rounded-lg px-2 py-1 text-graphite-500 hover:bg-graphite-100 hover:text-graphite-950">
                          Изменить
                        </button>
                        <button onClick={() => deleteOffer(o.id)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-graphite-400">Пока нет акций</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editingArticle && (
        <ArticleForm
          initial={editingArticle === 'new' ? null : editingArticle}
          onCancel={() => setEditingArticle(null)}
          onSave={saveArticle}
        />
      )}
      {editingOffer && (
        <OfferForm
          initial={editingOffer === 'new' ? null : editingOffer}
          onCancel={() => setEditingOffer(null)}
          onSave={saveOffer}
        />
      )}
    </div>
  )
}

import { useMemo, useState } from 'react'
import * as deskApi from '../../api/stoDesk'
import type { DeskService } from '../../api/stoDesk'
import { ApiError } from '../../api/client'
import { Icon } from '../../components/ui/Icon'
import { ACard, AButton, AInput, AModal, ASwitch, ADropdown, ADropdownItem } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice } from '../../utils/format'
import { cn } from '../../utils/cn'
import { EmptyState, PageTitle, useDesk } from './shared'

const shortShop = (name: string) => name.replace('Спорт-авто на ', '')

export default function ServicesPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const { shops, shopId } = useAdminShopStore()
  const pushToast = useToastStore((s) => s.push)
  const { openMaster } = useDesk()
  const { data, loading, reload } = useAsync(() => deskApi.getServices(), [])
  const [editing, setEditing] = useState<DeskService | 'new' | null>(null)
  const [q, setQ] = useState('')
  const isAdmin = admin?.role === 'admin'
  const canEdit = isAdmin || admin?.role === 'sto_admin'

  const services = (data ?? []).filter((s) => !q || s.title.toLowerCase().includes(q.toLowerCase()) || s.category?.toLowerCase().includes(q.toLowerCase()))
  const currentShop = shops.find((s) => s.id === shopId)

  async function toggleActive(s: DeskService) {
    try {
      await deskApi.updateService(s.id, { isActive: !s.isActive })
      pushToast(s.isActive ? 'Услуга выключена' : 'Услуга включена', 'success')
      reload()
    } catch {
      pushToast('Не удалось изменить услугу', 'error')
    }
  }
  async function remove(s: DeskService) {
    if (!confirm(`Удалить услугу «${s.title}»?`)) return
    try {
      await deskApi.deleteService(s.id)
      pushToast('Услуга удалена', 'success')
      reload()
    } catch (err) {
      pushToast(err instanceof ApiError && err.status === 409 ? 'По услуге уже есть записи — её можно только выключить' : 'Не удалось удалить услугу', 'error')
    }
  }

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageTitle
        title="Услуги"
        subtitle={
          isAdmin
            ? 'Цена и длительность задаются для всей сети, а в каждом филиале их можно переопределить'
            : `Можно включать и выключать услуги и менять цену/длительность для филиала «${currentShop ? shortShop(currentShop.name) : ''}»`
        }
      >
        {isAdmin && (
          <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setEditing('new')}>
            Добавить услугу
          </AButton>
        )}
      </PageTitle>
      <div className="relative mb-3 max-w-sm">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
        <AInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти услугу" className="pl-9" />
      </div>

      {loading && !data ? (
        <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
      ) : services.length === 0 ? (
        <ACard>
          <EmptyState icon={<Icon name="wrench" size={30} />} title="Услуг не найдено" />
        </ACard>
      ) : (
        <ACard className="overflow-x-auto lg:overflow-visible">
          <table className="w-full min-w-[1080px] text-sm">
            <thead>
              <tr className="border-b border-[var(--a-border)] text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">
                <th className="px-4 py-2.5">Услуга</th>
                <th className="px-3 py-2.5">Длительность</th>
                <th className="px-3 py-2.5">Цена от</th>
                <th className="px-3 py-2.5">Филиалы</th>
                <th className="px-3 py-2.5">Мастера в филиале</th>
                <th className="px-3 py-2.5">Онлайн-запись</th>
                <th className="px-3 py-2.5">Статус</th>
                <th className="w-12 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--a-border-light)]">
              {services.map((s) => {
                const here = s.shops.find((sh) => sh.shopId === shopId)
                const offeredShops = s.shops.filter((sh) => sh.offered)
                const everywhere = offeredShops.length === s.shops.length
                const durations = new Set(offeredShops.map((sh) => sh.effectiveDurationMinutes))
                const prices = new Set(offeredShops.map((sh) => sh.effectivePriceFrom))
                return (
                  <tr key={s.id} className={cn('hover:bg-[#FAFAFB]', !s.isActive && 'opacity-60')}>
                    <td className="px-4 py-2.5">
                      <button onClick={() => canEdit && setEditing(s)} className="text-left font-medium text-[var(--a-text)] hover:underline">
                        {s.title}
                      </button>
                      {(s.category || s.shortDescription) && (
                        <div className="max-w-[360px] truncate text-xs text-[var(--a-text-muted)]">{[s.category, s.shortDescription].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                      {here?.effectiveDurationMinutes ?? s.durationMinutes} мин
                      {durations.size > 1 && <div className="text-xs text-[var(--a-text-muted)]">по филиалам разная</div>}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                      {formatPrice(here?.effectivePriceFrom ?? s.priceFrom)}
                      {prices.size > 1 && <div className="text-xs text-[var(--a-text-muted)]">по филиалам разная</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      {everywhere ? (
                        <span className="text-[var(--a-text)]">Все</span>
                      ) : offeredShops.length === 0 ? (
                        <span className="text-[#B42328]">Нигде</span>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {offeredShops.map((sh) => {
                            const shop = shops.find((x) => x.id === sh.shopId)
                            return (
                              <span key={sh.shopId} className="rounded bg-[#F5F6F8] px-1.5 py-0.5 text-xs text-[var(--a-text-secondary)]">
                                {shop ? shortShop(shop.name) : sh.shopId}
                              </span>
                            )
                          })}
                        </span>
                      )}
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5">
                      {!here?.offered ? (
                        <span className="text-[var(--a-text-muted)]">—</span>
                      ) : here.masters.length === 0 ? (
                        <span className="font-medium text-[#B42328]">никто — клиенты не смогут записаться</span>
                      ) : (
                        <span className="flex flex-wrap gap-x-1.5 gap-y-0.5">
                          {here.masters.map((m, i) => (
                            <button
                              key={m.id}
                              onClick={() => openMaster(m.id)}
                              title={m.onlineBookingEnabled ? 'Открыть карточку мастера' : 'Онлайн-запись у мастера выключена — на сайте его не видно'}
                              className={cn('hover:underline', m.onlineBookingEnabled ? 'text-[var(--a-text)]' : 'text-[var(--a-text-muted)] line-through')}
                            >
                              {m.fullName.split(' ')[0]}
                              {i < here.masters.length - 1 && ','}
                            </button>
                          ))}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">{s.onlineBooking ? <span className="text-[#1E7A45]">Да</span> : <span className="text-[var(--a-text-muted)]">Только через админа</span>}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium', s.isActive ? 'bg-[#E8F7ED] text-[#1E7A45]' : 'bg-[#F2F3F5] text-[#687386]')}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', s.isActive ? 'bg-[#35B86B]' : 'bg-[#A0A7B2]')} />
                        {s.isActive ? 'Активна' : 'Выключена'}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      {canEdit && (
                        <ADropdown
                          align="end"
                          width={200}
                          trigger={({ toggle }) => (
                            <button onClick={toggle} className="rounded-lg p-1.5 text-[var(--a-text-muted)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]" aria-label="Действия">
                              <Icon name="moreVertical" size={18} />
                            </button>
                          )}
                        >
                          <ADropdownItem icon={<Icon name="edit" size={15} />} onClick={() => setEditing(s)}>Изменить</ADropdownItem>
                          {isAdmin && (
                            <ADropdownItem icon={<Icon name={s.isActive ? 'close' : 'check'} size={15} />} onClick={() => toggleActive(s)}>
                              {s.isActive ? 'Выключить' : 'Включить'}
                            </ADropdownItem>
                          )}
                          {isAdmin && (
                            <ADropdownItem danger icon={<Icon name="trash" size={15} />} onClick={() => remove(s)}>Удалить</ADropdownItem>
                          )}
                        </ADropdown>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ACard>
      )}

      {editing && (
        <ServiceModal
          service={editing === 'new' ? null : editing}
          categories={[...new Set((data ?? []).map((s) => s.category).filter(Boolean) as string[])]}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

interface ShopDraft {
  shopId: string
  offered: boolean
  durationMinutes: string
  priceFrom: string
}

function ServiceModal({ service, categories, onClose, onSaved }: { service: DeskService | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const admin = useAdminAuthStore((s) => s.admin)
  const { shops } = useAdminShopStore()
  const pushToast = useToastStore((s) => s.push)
  const isAdmin = admin?.role === 'admin'
  const [title, setTitle] = useState(service?.title ?? '')
  const [category, setCategory] = useState(service?.category ?? '')
  const [description, setDescription] = useState(service?.shortDescription ?? '')
  const [duration, setDuration] = useState(String(service?.durationMinutes ?? 60))
  const [price, setPrice] = useState(String(service?.priceFrom ?? ''))
  const [isActive, setIsActive] = useState(service?.isActive ?? true)
  const [onlineBooking, setOnlineBooking] = useState(service?.onlineBooking ?? true)
  const [shopRows, setShopRows] = useState<ShopDraft[]>(() =>
    shops.map((sh) => {
      const row = service?.shops.find((r) => r.shopId === sh.id)
      return {
        shopId: sh.id,
        offered: row ? row.offered : true,
        durationMinutes: row?.durationMinutes !== undefined ? String(row.durationMinutes) : '',
        priceFrom: row?.priceFrom !== undefined ? String(row.priceFrom) : '',
      }
    }),
  )
  const [saving, setSaving] = useState(false)
  const editableShop = (id: string) => isAdmin || id === admin?.shopId

  const valid = useMemo(() => {
    const d = Number(duration)
    return title.trim() && Number.isInteger(d) && d >= 5 && price !== '' && Number(price) >= 0
  }, [title, duration, price])

  function patchRow(id: string, patch: Partial<ShopDraft>) {
    setShopRows((rows) => rows.map((r) => (r.shopId === id ? { ...r, ...patch } : r)))
  }

  async function save() {
    setSaving(true)
    const payloadShops = shopRows
      .filter((r) => editableShop(r.shopId))
      .map((r) => ({
        shopId: r.shopId,
        offered: r.offered,
        durationMinutes: r.durationMinutes ? Number(r.durationMinutes) : null,
        priceFrom: r.priceFrom !== '' ? Number(r.priceFrom) : null,
      }))
    try {
      if (!service) {
        await deskApi.createService({ title, category, shortDescription: description, durationMinutes: Number(duration), priceFrom: Number(price), isActive, onlineBooking, shops: payloadShops })
      } else if (isAdmin) {
        await deskApi.updateService(service.id, { title, category, shortDescription: description, durationMinutes: Number(duration), priceFrom: Number(price), isActive, onlineBooking, shops: payloadShops })
      } else {
        await deskApi.updateService(service.id, { shops: payloadShops })
      }
      pushToast(service ? 'Услуга сохранена' : 'Услуга добавлена', 'success')
      onSaved()
    } catch {
      pushToast('Не удалось сохранить услугу', 'error')
    } finally {
      setSaving(false)
    }
  }

  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'

  return (
    <AModal open onClose={onClose} title={service ? service.title : 'Новая услуга'} width={640}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label}>Название *</label>
            <AInput value={title} onChange={(e) => setTitle(e.target.value)} disabled={!isAdmin} />
          </div>
          <div>
            <label className={label}>Категория</label>
            <AInput value={category} onChange={(e) => setCategory(e.target.value)} disabled={!isAdmin} list="service-categories" placeholder="Например, Ходовая" />
            <datalist id="service-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Длительность, мин *</label>
              <AInput type="number" min={5} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} disabled={!isAdmin} />
            </div>
            <div>
              <label className={label}>Цена от, ₽ *</label>
              <AInput type="number" min={0} step={100} value={price} onChange={(e) => setPrice(e.target.value)} disabled={!isAdmin} />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Описание</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!isAdmin}
              rows={2}
              className="w-full rounded-lg border border-[var(--a-border)] px-3 py-2 text-sm outline-none focus:border-[var(--a-text-muted)] disabled:bg-[#FAFAFB]"
            />
          </div>
        </div>

        <div>
          <p className={label}>Филиалы · пустое поле = как для всей сети</p>
          <div className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
            {shopRows.map((r) => {
              const shop = shops.find((s) => s.id === r.shopId)
              const editable = editableShop(r.shopId)
              return (
                <div key={r.shopId} className={cn('grid grid-cols-[1fr_96px_110px] items-center gap-2 px-3 py-2', !editable && 'opacity-60')}>
                  <label className="flex items-center gap-2 text-sm text-[var(--a-text)]">
                    <input type="checkbox" checked={r.offered} disabled={!editable} onChange={(e) => patchRow(r.shopId, { offered: e.target.checked })} className="h-4 w-4 accent-[var(--a-accent)]" />
                    {shop ? shortShop(shop.name) : r.shopId}
                  </label>
                  <AInput
                    type="number"
                    min={5}
                    step={5}
                    value={r.durationMinutes}
                    placeholder={`${duration || '—'} мин`}
                    disabled={!editable || !r.offered}
                    onChange={(e) => patchRow(r.shopId, { durationMinutes: e.target.value })}
                    className="h-9"
                  />
                  <AInput
                    type="number"
                    min={0}
                    step={100}
                    value={r.priceFrom}
                    placeholder={`${price || '—'} ₽`}
                    disabled={!editable || !r.offered}
                    onChange={(e) => patchRow(r.shopId, { priceFrom: e.target.value })}
                    className="h-9"
                  />
                  {service && r.offered && (
                    <p className="col-span-3 -mt-0.5 text-xs text-[var(--a-text-muted)]">
                      Мастера:{' '}
                      {(() => {
                        const list = service.shops.find((x) => x.shopId === r.shopId)?.masters ?? []
                        return list.length ? list.map((m) => m.fullName + (m.onlineBookingEnabled ? '' : ' (офлайн)')).join(', ') : <span className="text-[#B42328]">никто не выполняет</span>
                      })()}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {isAdmin && (
          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-3 text-sm text-[var(--a-text)]">
              <span>
                Активна
                <span className="block text-xs text-[var(--a-text-muted)]">Выключенная услуга пропадает из записи везде</span>
              </span>
              <ASwitch checked={isActive} onChange={setIsActive} />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-[var(--a-text)]">
              <span>
                Доступна для онлайн-записи
                <span className="block text-xs text-[var(--a-text-muted)]">Если выключить, записать сможет только администратор или колл-центр</span>
              </span>
              <ASwitch checked={onlineBooking} onChange={setOnlineBooking} />
            </label>
          </div>
        )}

        <p className="text-xs text-[var(--a-text-muted)]">Какие мастера выполняют услугу, настраивается в разделе «Филиал» → сотрудник.</p>

        <div className="flex justify-end gap-2 pt-1">
          <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
          <AButton variant="primary" disabled={!valid} loading={saving} onClick={save}>
            {service ? 'Сохранить' : 'Добавить'}
          </AButton>
        </div>
      </div>
    </AModal>
  )
}

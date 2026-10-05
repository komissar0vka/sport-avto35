import { AccountLayout } from '../../components/layout/AccountLayout'
import { Icon } from '../../components/ui/Icon'
import { LoyaltyIdentifier } from '../../components/features/LoyaltyIdentifier'
import { useAsync } from '../../hooks/useAsync'
import { bonusesApi } from '../../api'
import { useAuthStore } from '../../store/useAuthStore'
import { formatDate } from '../../utils/format'

export default function AccountBonusesPage() {
  const { data: balance } = useAsync(() => bonusesApi.getBonusBalance(), [])
  const { data: history, loading } = useAsync(() => bonusesApi.getBonusHistory(), [])
  const { data: loyaltyCard, loading: loyaltyLoading, error: loyaltyError, reload: reloadLoyalty } = useAsync(() => bonusesApi.getLoyaltyCard(), [])
  const phone = useAuthStore((s) => s.user?.phone)

  return (
    <AccountLayout>
      <div className="rounded-2xl bg-graphite-950 p-6 text-white">
        <p className="text-sm text-graphite-300">Спорт-авто Клуб</p>
        <p className="mt-2 text-4xl font-bold">
          {loyaltyLoading ? '—' : loyaltyCard?.linked ? loyaltyCard.balance : (balance ?? '—')}{' '}
          <span className="text-lg font-normal text-graphite-400">бонусов</span>
        </p>
        <p className="mt-3 text-sm text-graphite-400">Бонусы можно использовать при оформлении заказа или записи в сервис.</p>
      </div>

      {loyaltyLoading ? (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-graphite-100 bg-white p-5 text-sm text-graphite-400">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-graphite-200 border-t-graphite-600" />
          Проверяем карту магазина в 1С…
        </div>
      ) : loyaltyError ? (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger/5 p-5 text-sm text-danger">
          <span>Не удалось проверить карту в 1С — {loyaltyError}</span>
          <button onClick={reloadLoyalty} className="shrink-0 font-medium underline">Повторить</button>
        </div>
      ) : loyaltyCard?.linked ? (
        <div className="mt-6">
          <LoyaltyIdentifier value={loyaltyCard.cardNumber} mode="card" />
          <p className="mt-2 text-xs text-graphite-400">Баланс по карте магазина: {loyaltyCard.balance} — обновлено {formatDate(loyaltyCard.updatedAt)}</p>

          {!!loyaltyCard.batches?.length && (
            <div className="mt-4 space-y-2">
              {loyaltyCard.batches.map((b, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl border border-graphite-100 p-3 text-sm">
                  <div>
                    <p className="font-medium text-graphite-950">{b.accruedAt ? `Начислено ${formatDate(b.accruedAt)}` : 'Начисление'}</p>
                    {b.expiresAt && <p className="text-xs text-graphite-400">Действует до {formatDate(b.expiresAt)}</p>}
                  </div>
                  <span className="font-semibold text-success">+{b.amount}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : phone ? (
        <div className="mt-6">
          <LoyaltyIdentifier value={phone} mode="phone" />
          <p className="mt-2 text-xs text-graphite-400">Физической карты пока нет — на кассе можно найти вас по номеру телефона.</p>
        </div>
      ) : null}

      <h2 className="mt-8 text-lg font-bold text-graphite-950">История операций</h2>
      <div className="mt-4 space-y-2">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : (
          history?.map((t) => (
            <div key={t.id} className="flex items-center justify-between rounded-xl border border-graphite-100 p-4">
              <div className="flex items-center gap-3">
                <span className={`flex h-9 w-9 items-center justify-center rounded-full ${t.type === 'earn' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
                  <Icon name={t.type === 'earn' ? 'plus' : 'minus'} size={15} />
                </span>
                <div>
                  <p className="text-sm font-medium text-graphite-950">{t.description}</p>
                  <p className="text-xs text-graphite-400">{formatDate(t.date)}</p>
                </div>
              </div>
              <span className={`font-semibold ${t.type === 'earn' ? 'text-success' : 'text-danger'}`}>
                {t.type === 'earn' ? '+' : ''}{t.amount}
              </span>
            </div>
          ))
        )}
      </div>
    </AccountLayout>
  )
}

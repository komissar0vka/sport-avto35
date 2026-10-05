import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import { shopsApi } from '../../api'

export default function ContactsPage() {
  const { data: shops, loading } = useAsync(() => shopsApi.getShops(), [])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Контакты' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Контакты</h1>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          {loading ? (
            <p className="text-graphite-400">Загрузка…</p>
          ) : (
            shops?.map((s) => (
              <div key={s.id} className="rounded-2xl border border-graphite-100 p-5">
                <h3 className="text-[15px] font-semibold text-graphite-950">{s.name}</h3>
                <div className="mt-2 space-y-1.5 text-sm text-graphite-600">
                  <p className="flex items-center gap-2"><Icon name="mapPin" size={15} className="text-graphite-400" /> {s.address}</p>
                  <p className="flex items-center gap-2"><Icon name="phone" size={15} className="text-graphite-400" /> <a href={`tel:${s.phone}`} className="hover:text-accent">{s.phone}</a></p>
                  <p className="flex items-center gap-2"><Icon name="clock" size={15} className="text-graphite-400" /> {s.hours}</p>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="hidden h-[320px] rounded-2xl bg-graphite-100 lg:flex lg:items-center lg:justify-center">
          <div className="text-center text-graphite-400">
            <Icon name="mapPin" size={32} className="mx-auto mb-2" />
            <p className="text-sm">Карта подключается через API</p>
          </div>
        </div>
      </div>
    </div>
  )
}

import { useState, useEffect, useRef } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Icon } from '../../components/ui/Icon'
import { useToastStore } from '../../store/useToastStore'
import { useVehicleStore } from '../../store/useVehicleStore'
import { vehiclesApi } from '../../api'
import { useAsync } from '../../hooks/useAsync'

const TRANSMISSIONS = [
  { value: 'AT', label: 'Автомат' },
  { value: 'MT', label: 'Механика' },
  { value: 'CVT', label: 'Вариатор' },
  { value: 'DCT', label: 'Робот' },
]

export default function AutoSelectPage() {
  const navigate = useNavigate()
  const pushToast = useToastStore((s) => s.push)
  const setActiveVehicle = useVehicleStore((s) => s.setActiveVehicle)

  const [mode, setMode] = useState<'manual' | 'vin'>('manual')
  const [make, setMake] = useState('')
  const [model, setModel] = useState('')
  const [year, setYear] = useState('')
  const [engine, setEngine] = useState('')
  const [transmission, setTransmission] = useState('AT')
  const [vin, setVin] = useState('')
  const [plate, setPlate] = useState('')
  const [mileage, setMileage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [decoded, setDecoded] = useState(false)
  const [decoding, setDecoding] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoLoading, setPhotoLoading] = useState(false)
  // A `partial` VIN decode (WMI-only, manufacturer known but no model) attaches a generic marque
  // photo with no model to key it by — held here so the [make, model] effect below can show it
  // instead of immediately clearing it back out the moment `make` changes but `model` is still
  // empty. Cleared automatically once a real model is set (see the effect).
  const partialPhotoRef = useRef<string | null>(null)
  // A *full* VIN decode (make+model both known) can also come back with a photo already attached
  // — RAVENOL's decoder gives a real vehicle photo directly (see ravenolVinDecoder.js) — but its
  // `model` text ("UNI-S (CS55 PLUS)") doesn't always match our own scraped fitment catalog's
  // title wording closely enough for the separate /photo lookup below to re-find it by string
  // search. Keyed by make+model so it's only reused for the exact pair it came from — changing
  // either (by re-decoding a different VIN, or picking a different model by hand) invalidates it.
  const decodedPhotoRef = useRef<{ key: string; url: string | null } | null>(null)

  const { data: makes } = useAsync(() => vehiclesApi.getMakes(), [])
  const { data: models } = useAsync(() => (make ? vehiclesApi.getModels(make) : Promise.resolve([])), [make])

  useEffect(() => {
    setModel('')
  }, [make])

  useEffect(() => {
    if (!make || !model) {
      setPhoto(partialPhotoRef.current)
      return
    }
    partialPhotoRef.current = null
    const key = `${make}|${model}`
    if (decodedPhotoRef.current?.key === key) {
      setPhoto(decodedPhotoRef.current.url)
      return
    }
    let cancelled = false
    setPhotoLoading(true)
    vehiclesApi.getModelPhoto(make, model).then((url) => {
      if (!cancelled) {
        setPhoto(url)
        setPhotoLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [make, model])

  async function handleDecodeVin() {
    if (vin.length < 11) return
    setDecoding(true)
    try {
      const result = await vehiclesApi.decodeVin(vin)
      if (result?.make) {
        setMake(result.make)
        setModel(result.model ?? '')
        setYear(String(result.year ?? ''))
        setEngine(result.engine ?? '')
        setTransmission(result.transmission ?? 'AT')
        setDecoded(true)
        // A `partial` (WMI-only) result has no model, so the [make, model] photo effect never
        // fires for it — stash the generic marque photo the backend already attached so that
        // effect can pick it up instead of leaving the placeholder up.
        partialPhotoRef.current = result.partial ? (result.photo ?? null) : null
        // A full result can *also* come with its own photo (RAVENOL's decoder) — key it to this
        // exact make+model so the effect above uses it directly instead of re-deriving one by a
        // string search that may not find the same match (see the ref's own comment above).
        decodedPhotoRef.current =
          !result.partial && result.photo !== undefined ? { key: `${result.make}|${result.model ?? ''}`, url: result.photo } : null
        pushToast(result.partial ? (result.note ?? 'Определён только производитель, укажите модель вручную') : 'VIN распознан, проверьте данные')
      } else {
        pushToast('Не удалось распознать VIN', 'error')
      }
    } finally {
      setDecoding(false)
    }
  }

  async function handleSubmit() {
    if (!make || !model || !year || !engine) return
    setSubmitting(true)
    const vehicle = await vehiclesApi.addVehicle({
      make,
      model,
      year: Number(year),
      engine,
      transmission: transmission as 'AT' | 'MT' | 'CVT' | 'DCT',
      vin: vin || undefined,
      plate: plate || undefined,
      mileage: Number(mileage) || 0,
      image: photo ?? undefined,
    })
    setActiveVehicle(vehicle.id)
    pushToast(`${vehicle.make} ${vehicle.model} добавлен`)
    navigate('/auto')
  }

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Мой автомобиль', to: '/auto' }, { label: 'Выбрать автомобиль' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Добавить автомобиль</h1>

      <div className="mt-6 flex gap-2">
        <button
          onClick={() => setMode('manual')}
          className={`rounded-full px-4 py-2 text-sm font-medium ${mode === 'manual' ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600'}`}
        >
          Вручную
        </button>
        <button
          onClick={() => setMode('vin')}
          className={`rounded-full px-4 py-2 text-sm font-medium ${mode === 'vin' ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600'}`}
        >
          По VIN
        </button>
      </div>

      <div className="mt-8 max-w-xl space-y-5">
        {mode === 'vin' && (
          <div className="flex items-end gap-2">
            <Input label="VIN номер" placeholder="XWEPB812BJ0012345" value={vin} onChange={(e) => setVin(e.target.value.toUpperCase())} icon={<Icon name="vin" size={16} />} className="flex-1" />
            <Button variant="secondary" onClick={handleDecodeVin} loading={decoding} disabled={vin.length < 11}>
              Распознать
            </Button>
          </div>
        )}

        {(mode === 'manual' || decoded) && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Select label="Марка" placeholder="Выберите марку" options={(makes ?? []).map((m) => ({ value: m, label: m }))} value={make} onChange={(e) => setMake(e.target.value)} />
              <Select label="Модель" placeholder="Выберите модель" options={(models ?? []).map((m) => ({ value: m, label: m }))} value={model} onChange={(e) => setModel(e.target.value)} disabled={!make} />
            </div>

            {(model || photo) && (
              <div className="h-40 w-full overflow-hidden rounded-2xl bg-graphite-100">
                {photoLoading ? (
                  <div className="h-full w-full animate-pulse" />
                ) : photo ? (
                  <img src={photo} alt={model ? `${make} ${model}` : make} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <img src="/img/brand/logo-mark.png" alt="Спорт-авто" className="h-14 w-auto opacity-40" />
                  </div>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Input label="Год выпуска" type="number" placeholder="2018" value={year} onChange={(e) => setYear(e.target.value)} />
              <Input label="Двигатель" placeholder="1.6 MPI" value={engine} onChange={(e) => setEngine(e.target.value)} />
            </div>
            <Select label="Коробка передач" options={TRANSMISSIONS} value={transmission} onChange={(e) => setTransmission(e.target.value)} />
            <div className="grid grid-cols-2 gap-4">
              <Input label="Госномер" placeholder="А123ВС35" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} />
              <Input label="Пробег, км" type="number" placeholder="78000" value={mileage} onChange={(e) => setMileage(e.target.value)} />
            </div>
            {mode === 'manual' && <Input label="VIN (опционально)" placeholder="XWEPB812BJ0012345" value={vin} onChange={(e) => setVin(e.target.value.toUpperCase())} />}

            <Button size="lg" fullWidth loading={submitting} disabled={!make || !model || !year || !engine} onClick={handleSubmit}>
              Сохранить автомобиль
            </Button>
          </>
        )}
      </div>

      <Link to="/auto" className="mt-8 inline-block text-sm font-medium text-graphite-500 hover:text-graphite-950">
        ← Назад к моим автомобилям
      </Link>
    </div>
  )
}

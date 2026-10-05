import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { formatPhoneRu } from '../../utils/format'

// Shown on the customer's bonus page so staff can scan/find them at the register. Encodes the
// real card number when one's linked, otherwise falls back to the phone number (most customers
// don't have a physical card yet — see scripts/sync_loyalty.mjs).
export function LoyaltyIdentifier({ value, mode }: { value: string; mode: 'card' | 'phone' }) {
  const displayValue = mode === 'phone' ? formatPhoneRu(value) : value
  const [qrSrc, setQrSrc] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    QRCode.toDataURL(displayValue, { margin: 1, width: 160 }).then(setQrSrc).catch(() => setQrSrc(null))
  }, [displayValue])

  return (
    <>
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-graphite-100 bg-white p-5 sm:flex-row sm:justify-between">
        <div className="flex flex-col items-center gap-2 sm:items-start">
          <p className="text-xs font-medium text-graphite-500">{mode === 'card' ? 'Номер карты' : 'По номеру телефона'}</p>
          <p className="font-mono text-lg font-semibold tracking-wider text-graphite-950">{displayValue}</p>
        </div>
        {qrSrc && (
          <button type="button" onClick={() => setFullscreen(true)} className="flex flex-col items-center gap-1">
            <img src={qrSrc} alt="QR-код" className="h-32 w-32 cursor-zoom-in" />
            <p className="text-[11px] text-graphite-400">Нажмите, чтобы увеличить</p>
          </button>
        )}
      </div>

      {fullscreen && qrSrc && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-white p-6"
          onClick={() => setFullscreen(false)}
        >
          <img src={qrSrc} alt="QR-код" className="h-[min(80vw,80vh)] w-[min(80vw,80vh)]" />
          <p className="font-mono text-2xl font-semibold tracking-wider text-graphite-950">{displayValue}</p>
          <p className="text-sm text-graphite-400">Покажите на кассе · нажмите, чтобы закрыть</p>
        </div>
      )}
    </>
  )
}

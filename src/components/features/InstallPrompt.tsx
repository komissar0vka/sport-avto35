import { useEffect, useState } from 'react'
import { Icon } from '../ui/Icon'
import { Button } from '../ui/Button'

const DISMISSED_KEY = 'sa_install_dismissed_at'
const SHOW_AGAIN_AFTER_DAYS = 14

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function recentlyDismissed() {
  const raw = localStorage.getItem(DISMISSED_KEY)
  if (!raw) return false
  const days = (Date.now() - Number(raw)) / (1000 * 60 * 60 * 24)
  return days < SHOW_AGAIN_AFTER_DAYS
}

// True once already running as the installed app — covers both "launched from the home screen
// icon" (display-mode: standalone, the standard signal) and iOS Safari's older/separate
// `navigator.standalone` flag. If either is true there's nothing to prompt for.
function runningAsInstalledApp() {
  return window.matchMedia('(display-mode: standalone)').matches || (window.navigator as { standalone?: boolean }).standalone === true
}

// Chrome/Edge/Android suppress the browser's own install UI unless the page calls
// preventDefault() on `beforeinstallprompt` and triggers it itself — this banner is that
// trigger. Safari/iOS never fire this event at all (no programmatic install prompt exists
// there), so the banner simply never appears for those visitors — acceptable for now, matches
// what was asked (basic installability, not per-browser instructions).
export function InstallPrompt() {
  const [deferredEvent, setDeferredEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (runningAsInstalledApp() || recentlyDismissed()) return
    const handler = (e: Event) => {
      e.preventDefault()
      setDeferredEvent(e as BeforeInstallPromptEvent)
      setVisible(true)
    }
    // Fires once the browser confirms the install actually completed — covers cases where the
    // user installs via the browser's own menu instead of this banner's button, so we still stop
    // asking (also covers this tab if it stays open through the install).
    const onInstalled = () => setVisible(false)
    window.addEventListener('beforeinstallprompt', handler)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handler)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (!visible || !deferredEvent) return null

  async function install() {
    await deferredEvent!.prompt()
    const { outcome } = await deferredEvent!.userChoice
    if (outcome !== 'accepted') localStorage.setItem(DISMISSED_KEY, String(Date.now()))
    setVisible(false)
  }

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()))
    setVisible(false)
  }

  return (
    <div className="fixed inset-x-3 bottom-20 z-40 flex items-center gap-3 rounded-2xl border border-graphite-100 bg-white p-3 shadow-[var(--shadow-card-hover)] sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-96 lg:bottom-6">
      <img src="/icons/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-graphite-950">Установить Спорт-авто</p>
        <p className="text-xs text-graphite-500">Быстрый доступ с главного экрана, без браузера</p>
      </div>
      <Button size="sm" onClick={install}>Установить</Button>
      <button onClick={dismiss} aria-label="Закрыть" className="shrink-0 rounded-full p-1.5 text-graphite-400 hover:bg-graphite-100">
        <Icon name="close" size={16} />
      </button>
    </div>
  )
}

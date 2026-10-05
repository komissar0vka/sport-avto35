import { useState, type ReactNode } from 'react'
import { cn } from '../../utils/cn'

interface Tab {
  key: string
  label: string
  content: ReactNode
}

export function Tabs({ tabs, defaultKey }: { tabs: Tab[]; defaultKey?: string }) {
  const [active, setActive] = useState(defaultKey ?? tabs[0]?.key)
  const activeTab = tabs.find((t) => t.key === active)

  return (
    <div>
      <div className="scrollbar-none flex gap-1 overflow-x-auto border-b border-graphite-100">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActive(tab.key)}
            className={cn(
              'relative shrink-0 px-4 py-3 text-sm font-medium transition-colors',
              active === tab.key ? 'text-graphite-950' : 'text-graphite-500 hover:text-graphite-800',
            )}
          >
            {tab.label}
            {active === tab.key && <span className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-accent" />}
          </button>
        ))}
      </div>
      <div className="pt-5">{activeTab?.content}</div>
    </div>
  )
}

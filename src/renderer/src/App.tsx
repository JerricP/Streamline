import clsx from 'clsx'
import { useCallback, useEffect, useState } from 'react'
import type { DriverReport, StreamingStatus } from '@shared/types'
import { Icon } from './components/Icon'
import type { IconName } from './components/Icon'
import { Logo } from './components/Logo'
import { SettingsDrawer } from './components/SettingsDrawer'
import { Toasts } from './components/Toasts'
import { CoolingSection } from './sections/Cooling'
import { DriversSection } from './sections/Drivers'
import { LightingSection } from './sections/Lighting'
import { SensorsSection, Vitals } from './sections/Sensors'
import { StreamingSection } from './sections/Streaming'
import { initialPage } from './lib/api'
import { useApp } from './state/AppState'
import { useSensors } from './state/useSensors'

/** Jump links to the parts of the one workspace. The ids match the tray's `page=` deep links. */
const JUMPS: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'overview', label: 'Overview', icon: 'pulse' },
  { id: 'fans', label: 'Cooling', icon: 'fan' },
  { id: 'lighting', label: 'Lighting', icon: 'light' },
  { id: 'drivers', label: 'Drivers', icon: 'drivers' },
  { id: 'streaming', label: 'Streaming', icon: 'stream' },
  { id: 'sensors', label: 'Sensors', icon: 'sensors' }
]

function jumpTo(id: string) {
  const target = document.getElementById(id)
  if (!target) return
  if (target instanceof HTMLDetailsElement) target.open = true
  target.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export function App() {
  const { ready } = useApp()
  const sensors = useSensors()
  const [settingsOpen, setSettingsOpen] = useState(initialPage === 'settings')
  const [drivers, setDrivers] = useState<DriverReport | null>(null)
  const [streaming, setStreaming] = useState<StreamingStatus | null>(null)
  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  // Honour the tray's deep link (e.g. "Check drivers…") once the workspace is on screen.
  useEffect(() => {
    const page = initialPage
    if (ready && page && page !== 'settings' && page !== 'overview') {
      window.setTimeout(() => jumpTo(page), 150)
    }
  }, [ready])

  const monitoring = sensors.status?.monitor?.state === 'running'
  const simulated = sensors.status?.monitor?.simulated === true
  const updates = drivers?.items.filter((item) => item.status === 'update-available').length ?? 0
  const sensorCount = (sensors.status?.snapshot?.hardware ?? []).reduce((sum, hw) => sum + hw.sensors.length, 0)

  const meta: Record<string, string | null> = {
    drivers: updates > 0 ? String(updates) : null,
    sensors: monitoring && sensorCount > 0 ? String(sensorCount) : null,
    streaming: streaming?.apps.some((a) => a.running) ? 'Live' : null
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <Logo size={30} />
          <div className="brand__text">
            <div className="brand__name">Streamline</div>
            <div className="brand__sub">{drivers?.board ?? 'Hardware control'}</div>
          </div>
        </div>

        <nav className="nav" aria-label="Sections">
          {JUMPS.map((jump) => (
            <button
              key={jump.id}
              className="nav__item"
              onClick={() => jumpTo(jump.id)}
              disabled={!ready || (jump.id === 'sensors' && !monitoring)}
            >
              <Icon name={jump.icon} size={16} />
              <span className="nav__label">{jump.label}</span>
              {meta[jump.id] && (
                <span className={clsx('nav__meta', jump.id === 'drivers' && 'nav__meta--attention')}>
                  {meta[jump.id]}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="rail__foot">
          <span className={clsx('status', monitoring && 'status--live')} title="Hardware monitoring">
            <span className="status__dot" aria-hidden />
            <span className="status__label">
              {monitoring ? (simulated ? 'Monitoring (simulated)' : 'Monitoring') : 'Monitoring off'}
            </span>
          </span>
          <button
            className="icon-button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            title="Settings"
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </aside>

      <main className="content">
        {!ready ? (
          <div className="connecting">
            <Logo size={28} className="logo--pulse" />
            Connecting to Streamline…
          </div>
        ) : (
          <div className="workspace">
            <div className="area-vitals">
              <Vitals sensors={sensors} />
            </div>
            <div className="area-cooling">
              <CoolingSection />
            </div>
            <div className="area-lighting">
              <LightingSection monitoring={monitoring} />
            </div>
            <div className="area-drivers">
              <DriversSection onReport={setDrivers} />
            </div>
            <div className="area-streaming">
              <StreamingSection onStatus={setStreaming} />
            </div>
            <div className="area-sensors">
              <SensorsSection sensors={sensors} />
            </div>
          </div>
        )}
      </main>

      <SettingsDrawer open={settingsOpen} onClose={closeSettings} />
      <Toasts />
    </div>
  )
}

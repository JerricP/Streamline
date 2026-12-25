import { useCallback, useEffect, useState } from 'react'
import type { LightingMode, LightingState, LightingStatus } from '@shared/types'
import clsx from 'clsx'
import { Icon } from '../components/Icon'
import { Segmented } from '../components/Segmented'
import { Toggle } from '../components/Toggle'
import { MemoryLightingDevice } from './MemoryLighting'
import { api, errorMessage } from '../lib/api'
import { useApp } from '../state/AppState'

const MODES: Array<{ mode: LightingMode; label: string; usesColor: boolean }> = [
  { mode: 'static', label: 'Static', usesColor: true },
  { mode: 'breathing', label: 'Breathing', usesColor: true },
  { mode: 'flashing', label: 'Flashing', usesColor: true },
  { mode: 'spectrum', label: 'Colour cycle', usesColor: false },
  { mode: 'rainbow', label: 'Rainbow', usesColor: false },
  { mode: 'off', label: 'Off', usesColor: false }
]

const SWATCHES = ['#ffffff', '#ff2a2a', '#ff7a00', '#ffd400', '#2aff6a', '#00c8ff', '#2a5bff', '#a12aff']

const DEFAULT_STATE: LightingState = { mode: 'static', color: '#ffffff', includeHeaders: false }

export function LightingSection({ monitoring }: { monitoring: boolean }) {
  const { notify } = useApp()
  const [status, setStatus] = useState<LightingStatus | null>(null)
  const [draft, setDraft] = useState<LightingState>(DEFAULT_STATE)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const next = await api.lighting.status()
      setStatus(next)
      if (next.saved) setDraft(next.saved)
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const apply = async () => {
    setBusy(true)
    try {
      setStatus(await api.lighting.apply(draft))
      notify('Lighting applied', 'success')
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const usesColor = MODES.find((entry) => entry.mode === draft.mode)?.usesColor ?? false
  const devices = status?.devices ?? []
  const hasHeaders = devices.some((device) => device.argbHeaders > 0)

  return (
    <section className="card" id="lighting">
      <header className="card__head">
        <span className="card__title">
          <Icon name="light" />
          Lighting
          {devices.length > 0 && (
            <span className="card__meta">
              {devices.length} device{devices.length === 1 ? '' : 's'}
            </span>
          )}
        </span>
        <button
          className="icon-button"
          onClick={() => void refresh()}
          disabled={loading}
          aria-label="Look for controllers again"
          title="Look for controllers again"
        >
          <span className={loading ? 'spin' : undefined}>
            <Icon name="refresh" size={15} />
          </span>
        </button>
      </header>

      <div className="card__body">
        {status?.vendorServiceRunning && (
          <p className="note note--warn">
            <strong>Armoury Crate's lighting service is still running.</strong> It talks to the same controller and may
            overwrite what you set here. Stop or disable the “LightingService” Windows service (or uninstall Armoury
            Crate) once you're happy with Streamline.
          </p>
        )}

        {!loading && devices.length === 0 ? (
          <div className="empty">
            <h2>No Aura controller found</h2>
            <p>Streamline looks for the ASUS Aura USB lighting controller on the motherboard.</p>
          </div>
        ) : (
          // One block per lighting device, so more (e.g. RAM) can sit beside the motherboard.
          <div className="light-device">
            <div className="light-device__head">
              <span className="light-device__name">Motherboard</span>
              <span className="light-device__sub">ASUS Aura{devices[0] ? ` · ${devices[0].product}` : ''}</span>
            </div>
            <div className="preview" style={{ ['--glow' as string]: usesColor ? draft.color : undefined }}>
              <span className={clsx('preview__orb', `preview__orb--${draft.mode}`)} />
              <div>
                <div className="preview__mode">{MODES.find((entry) => entry.mode === draft.mode)?.label}</div>
                <div className="preview__sub">{usesColor ? draft.color.toUpperCase() : 'Aura motherboard'}</div>
              </div>
            </div>

            <div className="field">
              <span className="field__label">Effect</span>
              <Segmented
                wrap
                label="Lighting effect"
                value={draft.mode}
                options={MODES.map((entry) => ({ value: entry.mode, label: entry.label }))}
                onChange={(mode) => setDraft({ ...draft, mode })}
              />
            </div>

            {usesColor && (
              <div className="field">
                <label htmlFor="lighting-color">Colour</label>
                <div className="swatches">
                  {SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      className={clsx('swatch', draft.color === swatch && 'swatch--active')}
                      style={{ background: swatch }}
                      aria-label={swatch}
                      onClick={() => setDraft({ ...draft, color: swatch })}
                    />
                  ))}
                  <label className="swatch swatch--custom" title="Custom colour">
                    <input
                      id="lighting-color"
                      type="color"
                      value={draft.color}
                      onChange={(event) => setDraft({ ...draft, color: event.target.value })}
                    />
                  </label>
                </div>
              </div>
            )}

            {hasHeaders && (
              <div className="row">
                <div className="row__main">
                  <div className="row__title">
                    Include ARGB headers <span className="badge">experimental</span>
                  </div>
                  <div className="row__sub">Also set fans and strips plugged into the board's addressable headers.</div>
                </div>
                <Toggle
                  checked={draft.includeHeaders}
                  label="Include ARGB headers"
                  onChange={(next) => setDraft({ ...draft, includeHeaders: next })}
                />
              </div>
            )}

            <div className="actions">
              <button className="button button--primary" onClick={() => void apply()} disabled={busy || loading}>
                {busy ? 'Applying…' : 'Apply'}
              </button>
            </div>

            {devices.length > 0 && (
              <details className="fold">
                <summary>Controllers ({devices.length})</summary>
                {devices.map((device) => (
                  <div className="row" key={device.path}>
                    <div className="row__main">
                      <div className="row__title">{device.product}</div>
                      <div className="row__sub">
                        {device.productId} · firmware {device.firmware ?? 'unknown'} · {device.mainboardLeds} onboard
                        LED{device.mainboardLeds === 1 ? '' : 's'} · {device.argbHeaders} ARGB header
                        {device.argbHeaders === 1 ? '' : 's'}
                      </div>
                      {device.configTable && (
                        <div className="row__sub" title={device.configTable}>
                          config {device.configTable}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </details>
            )}
          </div>
        )}

        <MemoryLightingDevice monitoring={monitoring} />
      </div>
    </section>
  )
}

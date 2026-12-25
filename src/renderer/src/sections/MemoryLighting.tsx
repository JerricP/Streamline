import { useCallback, useEffect, useState } from 'react'
import type { MemoryLightingMode, MemoryLightingSpeed, MemoryLightingState, MemoryLightingStatus } from '@shared/types'
import clsx from 'clsx'
import { Icon } from '../components/Icon'
import { Segmented } from '../components/Segmented'
import { Slider } from '../components/Slider'
import { api, errorMessage } from '../lib/api'
import { useApp } from '../state/AppState'

const MODES: Array<{ mode: MemoryLightingMode; label: string; colors: 0 | 1 | 2 }> = [
  { mode: 'static', label: 'Static', colors: 1 },
  { mode: 'breathing', label: 'Breathing', colors: 2 },
  { mode: 'colorShift', label: 'Colour shift', colors: 2 },
  { mode: 'colorWave', label: 'Colour wave', colors: 2 },
  { mode: 'visor', label: 'Visor', colors: 2 },
  { mode: 'rain', label: 'Rain', colors: 2 },
  { mode: 'marquee', label: 'Marquee', colors: 1 },
  { mode: 'sequential', label: 'Sequential', colors: 1 },
  { mode: 'rainbowWave', label: 'Rainbow wave', colors: 0 },
  { mode: 'rainbow', label: 'Rainbow', colors: 0 },
  { mode: 'off', label: 'Off', colors: 0 }
]

const SPEEDS: Array<{ value: MemoryLightingSpeed; label: string }> = [
  { value: 'slow', label: 'Slow' },
  { value: 'medium', label: 'Medium' },
  { value: 'fast', label: 'Fast' }
]

const SWATCHES = ['#ffffff', '#ff2a2a', '#ff7a00', '#ffd400', '#2aff6a', '#00c8ff', '#2a5bff', '#a12aff']

const DEFAULT_STATE: MemoryLightingState = {
  mode: 'static',
  color: '#ffffff',
  color2: '#2a5bff',
  speed: 'medium',
  brightness: 100
}

function ColorPicker({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (next: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="swatches">
        {SWATCHES.map((swatch) => (
          <button
            key={swatch}
            className={clsx('swatch', value === swatch && 'swatch--active')}
            style={{ background: swatch }}
            aria-label={swatch}
            onClick={() => onChange(swatch)}
          />
        ))}
        <label className="swatch swatch--custom" title="Custom colour">
          <input id={id} type="color" value={value} onChange={(event) => onChange(event.target.value)} />
        </label>
      </div>
    </div>
  )
}

/**
 * Corsair RGB memory, set straight on the DIMMs' own controllers (no iCUE),
 * shown as its own device block in the Lighting card. It needs monitoring on,
 * because the memory bus is reached through the same administrator helper as
 * the fans.
 */
export function MemoryLightingDevice({ monitoring }: { monitoring: boolean }) {
  const { notify } = useApp()
  const [status, setStatus] = useState<MemoryLightingStatus | null>(null)
  const [draft, setDraft] = useState<MemoryLightingState>(DEFAULT_STATE)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(
    async (rescan = false) => {
      setLoading(true)
      try {
        const next = await api.memoryLighting.status(rescan)
        setStatus(next)
        if (next.saved) setDraft(next.saved)
      } catch (error) {
        notify(errorMessage(error), 'error')
      } finally {
        setLoading(false)
      }
    },
    [notify]
  )

  // Look again whenever monitoring comes on or goes off.
  useEffect(() => {
    void refresh()
  }, [refresh, monitoring])

  const apply = async () => {
    setBusy(true)
    try {
      setStatus(await api.memoryLighting.apply(draft))
      notify('Memory lighting applied', 'success')
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const spec = MODES.find((entry) => entry.mode === draft.mode) ?? MODES[0]
  const modules = status?.modules ?? []
  const supported = modules.filter((module) => module.supported)
  const animated = !['static', 'off'].includes(draft.mode)

  return (
    <div className="light-device" id="memory">
      <div className="light-device__head">
        <span className="light-device__name">Memory</span>
        <span className="light-device__sub">
          Corsair{supported.length > 0 ? ` · ${supported[0].name} · ${supported.length} module${supported.length === 1 ? '' : 's'}` : ''}
        </span>
        <button
          className="icon-button"
          onClick={() => void refresh(true)}
          disabled={loading || !status?.helperRunning}
          aria-label="Look for RGB memory again"
          title="Look for RGB memory again"
        >
          <span className={loading ? 'spin' : undefined}>
            <Icon name="refresh" size={15} />
          </span>
        </button>
      </div>

      <div>
        {status?.vendorAppRunning && (
          <p className="note note--warn">
            <strong>iCUE is running.</strong> It writes to the same memory controllers and may undo what you set here.
            Quit iCUE (and stop it starting with Windows) once you're happy with Streamline.
          </p>
        )}
        {status?.message && <p className="note note--warn">{status.message}</p>}

        {!status?.helperRunning ? (
          <div className="empty">
            <h2>Turn on monitoring first</h2>
            <p>Memory lighting goes through the same administrator helper as fans and sensors.</p>
          </div>
        ) : !loading && supported.length === 0 ? (
          <div className="empty">
            <h2>No Corsair RGB memory found</h2>
            <p>
              {modules.length > 0
                ? `Found ${modules.length} Corsair controller${modules.length === 1 ? '' : 's'} of a model Streamline doesn't know yet, so it was left alone.`
                : 'Streamline looks for the lighting controllers on Corsair Vengeance RGB and Dominator memory.'}
            </p>
          </div>
        ) : (
          <>
            <div className="field">
              <span className="field__label">Effect</span>
              <Segmented
                wrap
                label="Memory lighting effect"
                value={draft.mode}
                options={MODES.map((entry) => ({ value: entry.mode, label: entry.label }))}
                onChange={(mode) => setDraft({ ...draft, mode })}
              />
            </div>

            {spec.colors >= 1 && (
              <ColorPicker
                id="memory-color"
                label={spec.colors === 2 ? 'First colour' : 'Colour'}
                value={draft.color}
                onChange={(color) => setDraft({ ...draft, color })}
              />
            )}
            {spec.colors === 2 && (
              <ColorPicker
                id="memory-color2"
                label="Second colour"
                value={draft.color2}
                onChange={(color2) => setDraft({ ...draft, color2 })}
              />
            )}

            {animated && (
              <div className="field">
                <span className="field__label">Speed</span>
                <Segmented
                  label="Effect speed"
                  value={draft.speed}
                  options={SPEEDS}
                  onChange={(speed) => setDraft({ ...draft, speed })}
                />
              </div>
            )}

            {draft.mode !== 'off' && spec.colors > 0 && (
              <div className="field">
                <span className="field__label" id="memory-brightness">
                  Brightness {draft.brightness}%
                </span>
                <Slider
                  labelId="memory-brightness"
                  value={draft.brightness}
                  onChange={(brightness) => setDraft({ ...draft, brightness })}
                />
              </div>
            )}

            <div className="actions">
              <button className="button button--primary" onClick={() => void apply()} disabled={busy || loading}>
                {busy ? 'Applying…' : 'Apply'}
              </button>
            </div>
          </>
        )}

        {(modules.length > 0 || (status?.sticks.length ?? 0) > 0) && (
          <details className="fold">
            <summary>Memory ({status?.sticks.length || modules.length})</summary>
            {modules.map((module) => (
              <div className="row" key={module.key}>
                <div className="row__main">
                  <div className="row__title">{module.name}</div>
                  <div className="row__sub">
                    {module.bus} · 0x{module.address.toString(16).toUpperCase()} · product 0x
                    {module.productId.toString(16).padStart(4, '0').toUpperCase()} · firmware {module.firmware}
                    {!module.supported && ' · not supported yet'}
                  </div>
                </div>
              </div>
            ))}
            {status?.sticks.map((stick) => (
              <div className="row" key={stick.slot}>
                <div className="row__main">
                  <div className="row__title">{stick.partNumber || 'Unknown part'}</div>
                  <div className="row__sub">
                    {stick.slot} · {stick.manufacturer || 'unknown maker'}
                  </div>
                </div>
              </div>
            ))}
          </details>
        )}
      </div>
    </div>
  )
}

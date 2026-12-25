import { Dialog } from '@base-ui/react/dialog'
import { useEffect, useState } from 'react'
import type { SetupStatus, TextSize, ThemePreference } from '@shared/types'
import { Icon } from './Icon'
import { Segmented } from './Segmented'
import { Toggle } from './Toggle'
import { api, errorMessage } from '../lib/api'
import { pageZoom, useApp } from '../state/AppState'

const THEMES: Array<{ value: ThemePreference; label: string }> = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' }
]

const TEXT_SIZES: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: '1', label: '100%' },
  { value: '1.15', label: '115%' },
  { value: '1.3', label: '130%' },
  { value: '1.5', label: '150%' }
]

/** App preferences, in a panel that slides over the workspace instead of a page of its own. */
export function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, appInfo, updateSettings, notify } = useApp()
  const [setup, setSetup] = useState<SetupStatus | null>(null)
  useEffect(() => {
    if (open) api.setup.status().then(setSetup, () => setSetup(null))
  }, [open])
  const patch = async (changes: Parameters<typeof updateSettings>[0]) => {
    try {
      await updateSettings(changes)
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="drawer__scrim" />
        <Dialog.Popup className="drawer__panel">
          <header className="drawer__head">
            <Dialog.Title className="drawer__title">Settings</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close settings">
              <Icon name="close" />
            </Dialog.Close>
          </header>

          {!settings ? (
            <p className="muted">Loading settings…</p>
          ) : (
            <>
              <div className="drawer__group">
                <div className="drawer__label">Startup</div>
                <div className="row">
                  <div className="row__main">
                    <div className="row__title">Start with Windows</div>
                    <div className="row__sub">Sit in the tray from sign-in and re-apply your lighting.</div>
                  </div>
                  <Toggle
                    checked={settings.startWithWindows}
                    label="Start with Windows"
                    onChange={(next) => void patch({ startWithWindows: next })}
                  />
                </div>
                {setup && (
                  <div className="row">
                    <div className="row__main">
                      <div className="row__title">Monitoring without a prompt</div>
                      <div className="row__sub">
                        {setup.silentHelper
                          ? 'Set up by the installer: fans and sensors start at sign-in without asking for administrator rights.'
                          : setup.installed
                            ? 'Not set up, so Windows asks for administrator rights each time monitoring starts. Reinstalling Streamline fixes this.'
                            : 'Development build: Windows asks for administrator rights each time monitoring starts.'}
                      </div>
                    </div>
                    <span className={setup.silentHelper ? 'badge badge--accent' : 'badge'}>{setup.silentHelper ? 'Ready' : 'Off'}</span>
                  </div>
                )}
              </div>

              <div className="drawer__group">
                <div className="drawer__label">Appearance</div>
                <div className="field">
                  <span className="field__label">Theme</span>
                  <Segmented
                    label="Theme"
                    value={settings.theme}
                    options={THEMES}
                    onChange={(theme) => void patch({ theme })}
                  />
                </div>
                <div className="field">
                  <span className="field__label">Text size</span>
                  <Segmented
                    label="Text size"
                    value={String(settings.textSize)}
                    options={TEXT_SIZES}
                    onChange={(value) =>
                      void patch({ textSize: (value === 'auto' ? 'auto' : Number(value)) as TextSize })
                    }
                  />
                  <span className="field__hint">
                    Auto follows the window: larger on a 4K screen. Now {Math.round(pageZoom(settings.textSize) * 100)}%.
                  </span>
                </div>
                <div className="field">
                  <label htmlFor="accent">Accent colour</label>
                  <div className="toolbar">
                    <label className="swatch swatch--custom swatch--filled" style={{ background: settings.accent }}>
                      <input
                        id="accent"
                        type="color"
                        value={settings.accent}
                        onChange={(event) => void patch({ accent: event.target.value })}
                      />
                    </label>
                    <span className="mono muted">{settings.accent}</span>
                  </div>
                </div>
              </div>

              <div className="drawer__group">
                <div className="drawer__label">About</div>
                <div className="row__title">Streamline {appInfo?.version ?? ''}</div>
                <div className="row__sub">
                  Electron {appInfo?.electron} · Node {appInfo?.node} · {appInfo?.platform}
                </div>
                <div className="row__sub" title={appInfo?.dataDir}>
                  Data and logs: {appInfo?.dataDir ?? '—'}
                </div>
                <p className="fine-print">
                  Replaces Armoury Crate lighting and ASUS DriverHub. No telemetry; the only network request is the
                  driver check to ASUS.
                </p>
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

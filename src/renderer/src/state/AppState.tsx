import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import type { AppInfo, Settings, TextSize } from '@shared/types'
import { api, errorMessage } from '../lib/api'

/** The zoom a text size means here. Auto: 1 up to a 2400px-wide window, 1.1 up to 3400px, then 1.5 (4K at 100%). */
export function pageZoom(size: TextSize): number {
  if (size !== 'auto') return size
  const width = window.innerWidth
  return width >= 3400 ? 1.5 : width >= 2400 ? 1.1 : 1
}

export type ToastKind = 'info' | 'success' | 'error'

interface AppStateValue {
  ready: boolean
  appInfo: AppInfo | null
  settings: Settings | null
  notify: (text: string, kind?: ToastKind) => void
  updateSettings: (patch: Partial<Settings>) => Promise<void>
}

const AppStateContext = createContext<AppStateValue | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)

  const notify = useCallback((text: string, kind: ToastKind = 'info') => {
    if (kind === 'success') toast.success(text)
    else if (kind === 'error') toast.error(text)
    else toast(text)
  }, [])

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await api.settings.update(patch))
  }, [])

  useEffect(() => {
    Promise.all([api.app.info(), api.settings.get()])
      .then(([info, nextSettings]) => {
        setAppInfo(info)
        setSettings(nextSettings)
      })
      .catch((error) => notify(errorMessage(error), 'error'))
      .finally(() => setReady(true))
  }, [notify])

  // Reflect the chosen theme and accent as CSS custom properties.
  useEffect(() => {
    const root = document.documentElement
    if (settings?.accent) root.style.setProperty('--accent', settings.accent)
    const preference = settings?.theme ?? 'dark'
    const resolved =
      preference === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : preference
    root.dataset.theme = resolved
  }, [settings?.theme, settings?.accent])

  // Text size: the whole page zooms. "auto" follows the window, so a 4K screen gets larger text
  // and the workspace still spreads across it.
  useEffect(() => {
    const apply = () => {
      document.documentElement.style.setProperty('--zoom', String(pageZoom(settings?.textSize ?? 'auto')))
    }
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [settings?.textSize])

  const value = useMemo<AppStateValue>(
    () => ({ ready, appInfo, settings, notify, updateSettings }),
    [ready, appInfo, settings, notify, updateSettings]
  )

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useApp(): AppStateValue {
  const context = useContext(AppStateContext)
  if (!context) throw new Error('useApp must be used inside an AppStateProvider')
  return context
}

import { Menu, nativeImage, Tray } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { LightingMode, LightingState } from '@shared/types'

/** 16px and 32px (@2x) PNGs of resources/icon/streamline.svg (scripts/make-icons.mjs), inlined so the tray never depends on a file path. */
const ICON_16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAB+klEQVR4AZSSTWsTURiFn7n5oEma0KYm08ZKKqalfrSLIlRCEV1YFRc6O8WF+AP0B7h141b8ASKICzcjbqwgpKhEFC21sRuNaGIpjJG2hkziR5LxzqQJE0rBDPe877lwzrl33hnB9hOPx0/HYsOZ3qDedAJisdgciEeKwokeMSW2zU+APomelwDPdUVR+t1OVfi4vyeFPjKBvm8cfb/k4xKTB7g7mexILYvfMqCzd0jC42dh+CCnwhHSkX6JEOkB2QeDpIdCBPyKo2uXHQHng4Mk+rw8qP1AW/uIVsijfc7zcHMTfE2Wq9W21+nCqa5yNBgCPzyt/iRrVshWJMoVrn36hrr4gVv57y417AiYCQexT7qXGsOYncaYm8I4eQRj/jDGuUNE/Z7dA6IeL4mAVwZYLfjt3mxxn8V6/S8bfxq7B2w06qi5ZdSl96ivV1Bf5FAzq1xdKYIMe1fufn87SdiljRt7RzCOTXN7YlROXk4/KjEUZD4RBm+Tt1u1trTTRYdJMhMJgLzqxdEB9Nkx9HQS/XiSS6mIvH6dx8WyVHUv4d6aooF78tmySXbL5FmpwpmFAutm3S13uFAUS340h3NltYC29AXtzVe0V5I/l8gUuZxZw6h1my3LqkDzTtcNWjH/VX9J89lSqfRSyP85J7HYC6T5gm22j/oHAAD//2gUZMMAAAAGSURBVAMAfP/Wek6huhwAAAAASUVORK5CYII='
const ICON_32 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAD70lEQVR4AcSWy28bVRTGP4/xK45rNbHjNIK2JCGItglK0tLURBUV4iFQkPwHILFgz7IL/gBgz5IFS3aWCAhBoQElcgl5EPpQ1YY0MRVUE5MHzSRx42aG7wwz8TjxeAJRjHV/OnNn7j3fd8+99lhB9U84kWh96bCJxWKJagZCLS2pzxUFI4dNMBgZrDCQTCYbKT4M+F5BnT47BkTc51O+Rh3FwY9pwCGe5r26NiUejx+1Vl53cVmpwoPA/fbtW/wpfxDpUAzpsEWkEekGiyij0MgYszgSxQARsd0oihIwt2D3A7f+UOQoxo6dQba1C9m2Z5B9khwnJ0h7J7IdpKsD2WfJc+3Inibd7figs80tJfZlIODz4aP4cXyS6EDYz1yCzDSjAVSN9jgDU9oGO9WbpKn+xHH3Q4q/cyQJKE4xXu/0dew1UX4+tXZAAwORGJzik6V15IprRENuU2B/nXGDaBpKYkywKjP58AAGYoofnaEQzBX6dRSZeCh/B5n8r8jMzyIzxzhL7s4hc3sOb99ZgN/P1Ys44xp0zK4/ctSz8tJzC/pCUYpLQsGHyUcaU1Ymcfa0bR3HRm8i9T357iY6r952Pt5z7WmgN9wAZ/mniut7khzkhreBCA1IOVl6sKTvtbZA7Xse6tkeqOfJhW6og+TiGaiXyMunob5KXj8F9c1TeKOV56eGQ08D56LcAlOcWf5D/Hl1kxPdW00DbYEgmgNcPpu5DU8wkdOER39pexsPio85yb3VNNBrl5+lN78Ftrj0neLSt01KlD6f/7Ti/vWzLdU08OXDVaRuzCA18wtS02TiOlLjJHcDqVHyA0/6CPn2FlLf3MLHC0uAiIsJmvUqv5ioaUAG/Bv6m8I0wBkUl4pNL9fef450fxeIs3wvT/k5MtCDB+luhBSfzKmKPOptjsA8K1YFZpaLVcc6b4qOs79z3RUJI8x9lJVI0sdc1Wc9J5HtexrZfsYXyHlygbx4Al9cPIlwgNMt8bvaFtZKfEfwVq3maqC/0fH9p5EgE6ebokg3NSCdZGyWKESQTjWgP+EoP8dfK+zvB8vVwNmYGJCfX/rn6s1KOA5Yrf6nsyt4f6LAid7N1UBfnPvJVUv5K8RsE3Z0mCvCwLtjv+Py+CJKOs1767sfwsv3/kDm+j0yj8w0mVpAZoKMk2skl0dmVPgNmRFy9T4Gh+cxnNf2IVseoui6vlXulq9+/Ivv+FWyYrHMuCRsIPcnKVgsMgrqBu5rpXICzysjB2x/5boFnvMPNMDIGYb+WqFQ0P4HA8YVW1zWUGcDxpXFRXVIVi7iQh0N/CNO0Yr/Z8rW1uaYruPSYWHn5crf2i3OPv4GAAD///e5w3IAAAAGSURBVAMAa+HbExQX/PEAAAAASUVORK5CYII='

function trayIcon(): Electron.NativeImage {
  const image = nativeImage.createFromBuffer(Buffer.from(ICON_16, 'base64'), { scaleFactor: 1 })
  image.addRepresentation({ scaleFactor: 2, buffer: Buffer.from(ICON_32, 'base64') })
  return image
}

const QUICK_MODES: Array<{ mode: LightingMode; label: string }> = [
  { mode: 'static', label: 'Static' },
  { mode: 'breathing', label: 'Breathing' },
  { mode: 'rainbow', label: 'Rainbow' },
  { mode: 'off', label: 'Off' }
]

export interface TrayActions {
  openSettings: () => void
  openPage: (page: 'lighting' | 'drivers') => void
  applyLighting: (mode: LightingMode) => void
  quit: () => void
}

/**
 * The tray icon is Streamline's only always-present UI. Left click opens the
 * web page; the menu covers the quick actions that don't need it.
 */
export class AppTray {
  private readonly tray: Tray
  private lighting: LightingState | null

  constructor(
    private readonly actions: TrayActions,
    lighting: LightingState | null
  ) {
    this.lighting = lighting
    this.tray = new Tray(trayIcon())
    this.tray.setToolTip('Streamline')
    this.tray.on('click', () => actions.openSettings())
    this.render()
  }

  setLighting(state: LightingState): void {
    this.lighting = state
    this.render()
  }

  private render(): void {
    const current = this.lighting?.mode
    const lightingItems: MenuItemConstructorOptions[] = QUICK_MODES.map((entry) => ({
      label: entry.label,
      type: 'radio',
      checked: current === entry.mode,
      click: () => this.actions.applyLighting(entry.mode)
    }))

    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Streamline', click: () => this.actions.openSettings() },
        { type: 'separator' },
        { label: 'Lighting', submenu: lightingItems },
        { label: 'Check driver updates…', click: () => this.actions.openPage('drivers') },
        { type: 'separator' },
        { label: 'Quit', click: () => this.actions.quit() }
      ])
    )
  }

  destroy(): void {
    if (!this.tray.isDestroyed()) this.tray.destroy()
  }
}

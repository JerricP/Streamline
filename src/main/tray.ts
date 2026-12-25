import { Menu, nativeImage, Tray } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { LightingMode, LightingState } from '@shared/types'

/** 16px and 32px (@2x) PNGs of resources/icon/streamline.svg (scripts/make-icons.mjs), inlined so the tray never depends on a file path. */
const ICON_16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAACOklEQVR4AZRQXUiTURh+zreVIxu21sWWyoSgOSJYXXwhBVpCGaOQYoK4SLrMXYRBmYa7MIjd1M2uotHF1k04klGIF+maWBhteRFJRqWVm4H9CNnm5rf1njOm3xqD+jjP+57zvs/znO+8Egqf1mSq7zGb6wKECUKkAngvwLkk0xLADTREnpIk+BhjLkILobkCeM/FuVxDBhrJZKo9R2SZDv+1uIZrJdrY/1YaTFYc7fKh++YcLng/wNk3iSNOL6q2GUqoXEtPYA3qar3tGM70jmHPgdPQbtFB0mhRs8uCxkOdcF6NQFdtVNFZA/0BMlB9sqMfjB75/lUYAY8d967txZi/G8uLr8EYv49tsBnDGlU2zmKj32kReT2bht5QB4Xy59lxjNx24IG3Gelfy6JfDGUG72LDomeVO9B+6RG6PHE0tQ/BuNuGtdXvoqcOZQZToT6kQy04OX8eF1fdGKgagl+OY9JtRYdcMi7hU2ZgMW5H6OUCzvomcNATRqt3FP7onCD3nthHOU/YXCUGjeYajF4+jidX2tC2vxZ6nRapbA7prCIUqQzPm0PkxRKDryspxOe/YUf1VtzqlDE9eArPrjvQ02rjXNyNvhVZHaR8Pp8oFn78zsB1J4r+4RjG3ySwQufMuoLZxE8MhOK4//xjkSoyaZPcYEacVGEk/gnu4DSabjyGfTAs5vEwtqBiFLZkMCMtLS0GaPOiUPr3yDVcy2egJJNfDudycFMxSIgQnlYA7wU5l2voOuUPAAAA//+JPYIMAAAABklEQVQDAPrN5+kOJ6dJAAAAAElFTkSuQmCC'
const ICON_32 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAFIklEQVR4AbRXC0wUVxQ9M+wguqR8XHRZQNBo1Wo/aD9aGvwAShOVRG0rgYJJa7UtQaS1bSrpV22opqk1WgOpdg1tiWJFrBSxRQoYRMqvFRRQUD7LWkQgiiDszvS9kYWd3Z1dJDB5d+bd8+6957w3b99kWdi5PDw83KZO9X1BrfZdOhqjubSGHQpYCVCr1V7e3r5HNRo/3cSJrl1OTsxFlmXOj8ZoLq1BarV6e/tpaW1LMRIBarXPeoZRVDMM8zoJ9CY2Vk3DMIihtSmHedEhAUTlBpZljzMM42UeMJZ9WptyUC5TXVGASqWisz1oAsf/KRxQqfw0lEcUwHEuR4jjQeyRGjfBFV7TnoHSnep/lFTGk+MgTpj18vJSk6VZOZJ0VuGMGYERCFq3G69+VIjYXTWIiM9CZFIJoj+vRPimNASGxkMxQemwHMMgwp1cZAWc1Q6jSYCrpx8h+w3Lo/Zj7uJoPKbyJ+hwc1F6wnd2MBaGv4/128/Df/7K4UGZHscpA1iOYwNkxodgzawgrHsvF5M1c4Ywex1XdzXCNqYiNDYFDKuA3EW5WZ7nneUCKK50U2N59EFwI1hWGm9uAU+G44mgWHNI0ifcHCtBbDgLw7fDRSndnw/ud6O66EfkpMZAmzQPJ/aGoeDYB7jdUg3Li2WdLCGJ71DAlIBnJQn6xr9xPHkpijM/QUttPgb67qJTX4u6S+k49d1qVPyxHzxvFHNa6wpRc0Er9uVuDgW4TZZutuqiw+jr6bBZT+ANKMvZg1/3rkBeWhx+T4mC0fDAZqwJdCigu+OmKVZ8LtnwDRasSIDf3BDy+/cRMctb13/1aKjMsoRt+g4F1F5MkyQqOBciIBEr3zhCfv/F5Cy4ipffSiPYNqinPy+JHYnjUMC/BT+g7XqJbC1uwiT4PB4sClj1bgZWx2ViyrRA2XjLAYcCIPA4l/oaBk4ux8Y7m5HYv9WuJWu0yN8SgLULp1ly2fQdCyBp/QYe2gvXEPr1Wew4UY7cy62429dPRuTbl2sX4Lnpk+UDBkdGJGAwFn1EyMmym0j4+RJe3JmNyO/z8XFGGbRF9ei+LxXEMAy2LJttSpV9OhTgqXRG1KIZCFBJPzBGXkBVcycyy5uQnH0ZL+3Oxr7cGgnR4plToWAZCWbp2BVASc9sC8OONU8ja2so4kLmgnOynUIFddzrk9Q38jx4QZBglo7taoNRMUEz4Tbp4adCQYjfCZlDhISIK7LA3xNKZwWe8vMQ3/WbwbOQRIQOpoqPqqZOIkDsyt7sCqjXd1sl+qtcxRVJ27wEpZ+tRvrbS6HdFIzE8PlwVkjP/cOFdVb5loBdAb+UNOKn4uuWOSPysyqakHdF7zCWNRr7C+SjGOw6/Q8+PFaKrh7pLpfL4cnmTC9pIHlVciFDOOEuZNvb2/Vkn9waQm10Tle2IGzPWRz48wrKb3RgwGC0irp2q5usVgNWfXsOX5yqIueEwSrGHKCclFt8BQwjHDIftNXv6TcQAVcRnVKAwE+zyKGUg6hDfyE2tQBBO89gzb48cdY3bvfYSrfCTJyiAJ2u5StAaLaKkgHIKkPX1YuKpjsobexAp8UhJJNmBgu1Dzkx9NeMfLSZeLOIce2S5U8gBIRzWAB0uuZMnudfEQShnQyOS6O1KUdbW0uOiUB8BSZHr2/NEATDPOKnE9MRG6vWRmZ9lNamHOZFJQLogF6vbyerEUnMp7f3nrvRKCzieWHZaIzm0hqklqatrTmW1qYc5vY/AAAA///GPvJuAAAABklEQVQDAMJOBo3VcbUyAAAAAElFTkSuQmCC'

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

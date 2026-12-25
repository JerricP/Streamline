import { execFile } from 'node:child_process'
import type {
  MemoryLightingMode,
  MemoryLightingSpeed,
  MemoryLightingState,
  MemoryLightingStatus,
  MemoryModule,
  MemoryStick
} from '@shared/types'
import type { Logger } from './logger'

// Kept free of value imports from other source files so the unit tests can load it directly.
function parseHexColor(value: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  if (!match) throw new Error(`Not a #rrggbb colour: ${value}`)
  const hex = parseInt(match[1], 16)
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff]
}

/**
 * Lighting for Corsair RGB memory (Vengeance RGB, Dominator), without iCUE.
 *
 * Each DIMM has a small lighting controller on the memory SMBus. The elevated
 * sensor helper reaches that bus through LibreHardwareMonitor's PawnIO SMBus
 * driver and only does the bus work (probing, writing a buffer, checking the
 * controller's checksum). This file builds what goes into the buffers, so the
 * packet layout can be unit-tested anywhere.
 *
 * Protocol (as documented by the OpenRGB project's Corsair DRAM driver): an
 * effect is a 20-byte "effect configuration" buffer (id 1); a single colour is
 * written as the static effect plus a "colour data" buffer (id 2) of R, G, B,
 * 0xFF per LED. Buffers are protected by a CRC-8 the controller reports back
 * before they're committed. The controller keeps the last committed effect.
 */

export const EFFECT_BUFFER = 1
export const COLOR_BUFFER = 2

/** Corsair's USB/SMBus vendor id, which the helper checks in each controller's info block. */
export const CORSAIR_VENDOR_ID = 0x1b1c

interface ModeSpec {
  code: number
  /** How many custom colours the effect uses. */
  colors: 0 | 1 | 2
  /** Controller's direction byte; down/vertical are 0x01. */
  direction: number
}

export const MEMORY_MODES: Record<MemoryLightingMode, ModeSpec> = {
  static: { code: 0x10, colors: 1, direction: 0 },
  breathing: { code: 0x01, colors: 2, direction: 0 },
  colorShift: { code: 0x00, colors: 2, direction: 0 },
  colorWave: { code: 0x04, colors: 2, direction: 0x01 },
  visor: { code: 0x05, colors: 2, direction: 0x01 },
  rain: { code: 0x06, colors: 2, direction: 0x01 },
  marquee: { code: 0x07, colors: 1, direction: 0 },
  sequential: { code: 0x09, colors: 1, direction: 0x01 },
  rainbowWave: { code: 0x03, colors: 0, direction: 0x01 },
  rainbow: { code: 0x08, colors: 0, direction: 0 },
  off: { code: 0x10, colors: 0, direction: 0 }
}

const SPEEDS: Record<MemoryLightingSpeed, number> = { slow: 0, medium: 1, fast: 2 }

/** Product ids (from each controller's info block) and LED counts per model. */
const MODELS: Array<{ name: string; leds: number; pids: number[] }> = [
  { name: 'Corsair Vengeance RGB Pro DDR4', leds: 10, pids: [0x0100, 0x0101] },
  { name: 'Corsair Dominator Platinum RGB DDR4', leds: 12, pids: [0x0200, 0x0201] },
  { name: 'Corsair Vengeance RGB Pro SL DDR4', leds: 10, pids: [0x0300, 0x0301] },
  { name: 'Corsair Vengeance RGB RS DDR4', leds: 6, pids: [0x0400, 0x0401] },
  { name: 'Corsair Dominator Platinum RGB DDR5', leds: 12, pids: [0x0600, 0x0601] },
  { name: 'Corsair Vengeance RGB DDR5', leds: 10, pids: [0x0700, 0x0701, 0x0900, 0x0901, 0x0910, 0x0911] },
  { name: 'Corsair Dominator Titanium RGB DDR5', leds: 12, pids: [0x0800, 0x0801, 0x0810, 0x0811] },
  { name: 'Corsair Vengeance Shugo Series DDR5', leds: 10, pids: [0x0a00, 0x0a01, 0x0a10, 0x0a11] },
  { name: 'Corsair Vengeance RGB RS DDR5', leds: 6, pids: [0x0b00, 0x0b01] }
]

export function memoryModel(productId: number): { name: string; leds: number } | null {
  const model = MODELS.find((entry) => entry.pids.includes(productId))
  return model ? { name: model.name, leds: model.leds } : null
}

/** CRC-8 with polynomial 0x07 and initial value 0 (CRC-8/SMBUS), as the controller computes it. */
export function crc8(data: readonly number[]): number {
  let crc = 0
  for (const byte of data) {
    crc ^= byte & 0xff
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff
  }
  return crc
}

const percentToByte = (percent: number) => Math.round((Math.max(0, Math.min(100, percent)) / 100) * 255)

/** The 20-byte effect configuration buffer. */
export function effectPacket(state: MemoryLightingState): number[] {
  const spec = MEMORY_MODES[state.mode]
  const [r1, g1, b1] = spec.colors >= 1 ? parseHexColor(state.color) : [0, 0, 0]
  const [r2, g2, b2] = spec.colors >= 2 ? parseHexColor(state.color2) : [0, 0, 0]
  // A single colour is drawn from the colour buffer, already scaled (see colorPacket).
  const singleColor = state.mode === 'static' || state.mode === 'off'
  const brightness = singleColor ? 0xff : percentToByte(state.brightness)
  const packet = new Array<number>(20).fill(0)
  packet[0] = spec.code
  packet[1] = singleColor ? 0 : SPEEDS[state.speed]
  packet[2] = 0x01 // custom colours, not random ones
  packet[3] = spec.direction
  packet[4] = r1
  packet[5] = g1
  packet[6] = b1
  packet[7] = brightness
  packet[8] = r2
  packet[9] = g2
  packet[10] = b2
  packet[11] = brightness
  return packet
}

/** Static and off: R, G, B, 0xFF for every LED, scaled by brightness. */
export function colorPacket(state: MemoryLightingState, leds: number): number[] | null {
  if (state.mode !== 'static' && state.mode !== 'off') return null
  const scale = state.mode === 'off' ? 0 : Math.max(0, Math.min(100, state.brightness)) / 100
  const [r, g, b] = parseHexColor(state.color).map((value) => Math.round(value * scale))
  const packet: number[] = []
  for (let led = 0; led < leds; led++) packet.push(r, g, b, 0xff)
  return packet
}

export const DEFAULT_MEMORY_LIGHTING: MemoryLightingState = {
  mode: 'static',
  color: '#ffffff',
  color2: '#2a5bff',
  speed: 'medium',
  brightness: 100
}

/** The web UI is untrusted input: rebuild the state from known fields only. */
export function sanitizeMemoryLighting(input: Partial<MemoryLightingState>): MemoryLightingState {
  if (!input || !(String(input.mode) in MEMORY_MODES)) throw new Error('Unknown memory lighting effect')
  const color = String(input.color ?? DEFAULT_MEMORY_LIGHTING.color).toLowerCase()
  const color2 = String(input.color2 ?? DEFAULT_MEMORY_LIGHTING.color2).toLowerCase()
  parseHexColor(color)
  parseHexColor(color2)
  const speed = String(input.speed) in SPEEDS ? (input.speed as MemoryLightingSpeed) : 'medium'
  const brightness = Number.isFinite(Number(input.brightness)) ? Math.round(Math.max(0, Math.min(100, Number(input.brightness)))) : 100
  return { mode: input.mode as MemoryLightingMode, color, color2, speed, brightness }
}

// ---- Service ----------------------------------------------------------------

/** What the helper reports per controller. */
export interface RawMemoryModule {
  key: string
  bus: string
  address: number
  pid: number
  firmware: string
  protocol: number
}

export interface MemoryScan {
  modules: RawMemoryModule[]
  sticks: MemoryStick[]
  buses: number
}

/** The part of the sensor service that reaches the memory bus. */
export interface MemoryBus {
  readonly running: boolean
  /** Changes every time the helper starts, so a scan from an old helper isn't reused. */
  readonly session: number
  scanMemory(): Promise<MemoryScan>
  writeMemory(key: string, buffer: number, bytes: number[]): Promise<void>
}

export function toModule(raw: RawMemoryModule): MemoryModule {
  const model = memoryModel(raw.pid)
  return {
    key: raw.key,
    name: model?.name ?? 'Corsair RGB memory',
    bus: raw.bus,
    address: raw.address,
    productId: raw.pid,
    firmware: raw.firmware,
    protocol: raw.protocol,
    supported: model !== null
  }
}

export function isIcueRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FI', 'IMAGENAME eq iCUE.exe', '/NH'], { windowsHide: true }, (error, stdout) => {
      resolve(!error && /icue\.exe/i.test(stdout))
    })
  })
}

export interface MemoryLightingOptions {
  bus: MemoryBus
  logger: Logger
  saved: () => MemoryLightingState | null
  save: (state: MemoryLightingState) => void
}

export class MemoryLightingService {
  private scan: { session: number; result: MemoryScan } | null = null
  private message: string | null = null
  private readonly options: MemoryLightingOptions

  constructor(options: MemoryLightingOptions) {
    this.options = options
  }

  private current(): MemoryScan | null {
    const { bus } = this.options
    return bus.running && this.scan?.session === bus.session ? this.scan.result : null
  }

  async status(rescan = false): Promise<MemoryLightingStatus> {
    const { bus, logger } = this.options
    if (bus.running && (rescan || !this.current())) {
      try {
        const result = await bus.scanMemory()
        this.scan = { session: bus.session, result }
        this.message =
          result.buses === 0
            ? 'The memory bus could not be opened. It needs the PawnIO driver; with it installed, restart monitoring.'
            : null
        logger.info('memory', `Found ${result.modules.length} Corsair memory controller(s) on ${result.buses} bus(es)`)
      } catch (error) {
        this.message = error instanceof Error ? error.message : String(error)
        logger.warn('memory', `Memory scan failed: ${this.message}`)
      }
    }
    const scan = this.current()
    return {
      helperRunning: bus.running,
      scanned: scan !== null,
      modules: (scan?.modules ?? []).map(toModule),
      sticks: scan?.sticks ?? [],
      vendorAppRunning: await isIcueRunning(),
      saved: this.options.saved(),
      message: bus.running ? this.message : null
    }
  }

  async apply(input: Partial<MemoryLightingState>): Promise<MemoryLightingStatus> {
    const state = sanitizeMemoryLighting(input)
    const { bus, logger } = this.options
    if (!bus.running) throw new Error('Turn on monitoring first: memory lighting goes through the same administrator helper.')
    if (!this.current()) await this.status(true)
    const scan = this.current()
    const modules = (scan?.modules ?? []).map(toModule).filter((module) => module.supported)
    if (modules.length === 0) throw new Error('No Corsair RGB memory that Streamline can drive was found.')
    for (const module of modules) {
      await bus.writeMemory(module.key, EFFECT_BUFFER, effectPacket(state))
      const colors = colorPacket(state, memoryModel(module.productId)?.leds ?? 0)
      if (colors) await bus.writeMemory(module.key, COLOR_BUFFER, colors)
    }
    this.options.save(state)
    logger.info('memory', `Applied ${state.mode} to ${modules.length} module(s)`)
    return this.status()
  }
}

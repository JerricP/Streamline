import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_MEMORY_LIGHTING,
  MemoryLightingService,
  colorPacket,
  crc8,
  effectPacket,
  memoryModel,
  sanitizeMemoryLighting,
  toModule
} from '../src/main/services/memoryLighting.ts'
import type { MemoryBus, MemoryScan } from '../src/main/services/memoryLighting.ts'
import type { MemoryLightingState } from '../src/shared/types.ts'

test('crc8 is CRC-8/SMBUS (poly 0x07, init 0)', () => {
  // Standard check value for "123456789".
  assert.equal(crc8([...Buffer.from('123456789')]), 0xf4)
  assert.equal(crc8([]), 0)
})

test('effect packet layout for a two-colour effect', () => {
  const packet = effectPacket({ mode: 'breathing', color: '#ff0000', color2: '#0000ff', speed: 'fast', brightness: 50 })
  assert.equal(packet.length, 20)
  assert.deepEqual(packet.slice(0, 12), [0x01, 2, 0x01, 0, 0xff, 0, 0, 128, 0, 0, 0xff, 128])
  assert.ok(packet.slice(12).every((byte) => byte === 0))
})

test('rainbow effects carry no colours and run downwards', () => {
  const packet = effectPacket({ ...DEFAULT_MEMORY_LIGHTING, mode: 'rainbowWave', speed: 'slow' })
  assert.deepEqual(packet.slice(0, 12), [0x03, 0, 0x01, 0x01, 0, 0, 0, 255, 0, 0, 0, 255])
})

test('static is the static effect plus a colour buffer scaled by brightness', () => {
  const state = { ...DEFAULT_MEMORY_LIGHTING, mode: 'static' as const, color: '#c86400', brightness: 50 }
  assert.equal(effectPacket(state)[0], 0x10)
  assert.equal(effectPacket(state)[7], 0xff)
  const colors = colorPacket(state, 10)
  assert.equal(colors?.length, 40)
  assert.deepEqual(colors?.slice(0, 4), [100, 50, 0, 0xff])
  assert.equal(colorPacket({ ...state, mode: 'rainbow' }, 10), null)
})

test('off writes black to every LED', () => {
  const colors = colorPacket({ ...DEFAULT_MEMORY_LIGHTING, mode: 'off', color: '#ffffff' }, 12)
  assert.equal(colors?.length, 48)
  assert.ok(colors?.every((byte, index) => (index % 4 === 3 ? byte === 0xff : byte === 0)))
})

test('known models by product id', () => {
  assert.deepEqual(memoryModel(0x0900), { name: 'Corsair Vengeance RGB DDR5', leds: 10 })
  assert.deepEqual(memoryModel(0x0601), { name: 'Corsair Dominator Platinum RGB DDR5', leds: 12 })
  assert.equal(memoryModel(0x1234), null)
  assert.equal(toModule({ key: '0:88', bus: 'b', address: 0x58, pid: 0x1234, firmware: '1', protocol: 4 }).supported, false)
})

test('sanitize rejects unknown effects and colours, clamps brightness', () => {
  assert.throws(() => sanitizeMemoryLighting({ mode: 'disco' as never }))
  assert.throws(() => sanitizeMemoryLighting({ mode: 'static', color: 'red' }))
  const clean = sanitizeMemoryLighting({ mode: 'static', color: '#ABCDEF', brightness: 250, speed: 'warp' as never })
  assert.deepEqual(clean, { mode: 'static', color: '#abcdef', color2: '#2a5bff', speed: 'medium', brightness: 100 })
})

function fakeBus(scan: MemoryScan) {
  const writes: Array<{ key: string; buffer: number; bytes: number[] }> = []
  const bus: MemoryBus = {
    running: true,
    session: 1,
    scanMemory: async () => scan,
    writeMemory: async (key, buffer, bytes) => {
      writes.push({ key, buffer, bytes })
    }
  }
  return { bus, writes }
}

const logger = { info() {}, warn() {}, error() {} } as never

test('apply writes only to supported modules, effect before colours', async () => {
  const { bus, writes } = fakeBus({
    buses: 1,
    sticks: [],
    modules: [
      { key: '0:88', bus: 'b', address: 0x58, pid: 0x0900, firmware: '1', protocol: 4 },
      { key: '0:89', bus: 'b', address: 0x59, pid: 0x4242, firmware: '1', protocol: 4 }
    ]
  })
  let saved: MemoryLightingState | null = null
  const service = new MemoryLightingService({ bus, logger, saved: () => saved, save: (state) => (saved = state) })
  await service.apply({ ...DEFAULT_MEMORY_LIGHTING, mode: 'static', color: '#ff0000' })
  assert.deepEqual(
    writes.map((write) => [write.key, write.buffer, write.bytes.length]),
    [
      ['0:88', 1, 20],
      ['0:88', 2, 40]
    ]
  )
  assert.equal((saved as MemoryLightingState | null)?.color, '#ff0000')
})

test('apply refuses when the helper is off or nothing supported is found', async () => {
  const off = fakeBus({ buses: 1, sticks: [], modules: [] })
  const stopped = new MemoryLightingService({ bus: { ...off.bus, running: false }, logger, saved: () => null, save: () => {} })
  await assert.rejects(stopped.apply(DEFAULT_MEMORY_LIGHTING), /monitoring/)
  const none = new MemoryLightingService({ bus: off.bus, logger, saved: () => null, save: () => {} })
  await assert.rejects(none.apply(DEFAULT_MEMORY_LIGHTING), /No Corsair/)
  assert.equal(off.writes.length, 0)
})

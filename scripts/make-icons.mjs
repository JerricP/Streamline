// Renders resources/icon/streamline.svg into the tray PNGs (16 and 32 px) and the Windows
// app icon resources/icon.ico (16-256 px). Run with `node scripts/make-icons.mjs` after
// changing the SVG, then paste the printed base64 into src/main/tray.ts.
// Needs Playwright's Chromium (dev machine only; not a project dependency).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const svg = readFileSync(new URL('../resources/icon/streamline.svg', import.meta.url), 'utf8')
// At 16 and 32 px the tile's 1.5px edge turns to mush and the stroke thins out, so the small
// sizes drop the edge and draw the stream bolder.
const small = svg.replace('stroke="#2d2d32" stroke-width="1.5"', '').replace('stroke-width="5"', 'stroke-width="6.4"')

const browser = await chromium.launch()
const page = await browser.newPage()
async function render(source, size) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`
  )
  return page.screenshot({ omitBackground: true, type: 'png' })
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = []
for (const size of sizes) pngs.push(await render(size <= 32 ? small : svg, size))
await browser.close()

// ICO with PNG entries (supported since Windows Vista).
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
sizes.forEach((size, index) => {
  const entry = 6 + index * 16
  header.writeUInt8(size >= 256 ? 0 : size, entry)
  header.writeUInt8(size >= 256 ? 0 : size, entry + 1)
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(pngs[index].length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += pngs[index].length
})
writeFileSync(new URL('../resources/icon.ico', import.meta.url), Buffer.concat([header, ...pngs]))
mkdirSync(new URL('../resources/icon/', import.meta.url), { recursive: true })
writeFileSync(new URL('../resources/icon/icon-256.png', import.meta.url), pngs[sizes.indexOf(256)])

console.log('ICON_16 =', pngs[sizes.indexOf(16)].toString('base64'))
console.log('ICON_32 =', pngs[sizes.indexOf(32)].toString('base64'))

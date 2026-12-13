// Renders the PWA icons in public/icons/ (and the favicon): node scripts/make-icons.ts
// Uses Playwright's Chromium (already a dev dependency), so no image tooling is needed.
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { GLYPH, RED } from './icon-glyph.ts'

// "any": rounded square like the favicon. "maskable": full bleed, glyph inside the 80% safe zone.
const ANY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${RED}"/>${GLYPH}</svg>`
const MASKABLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${RED}"/><g transform="translate(32 32) scale(.74) translate(-32 -32)">${GLYPH}</g></svg>`

writeFileSync('public/favicon.svg', `${ANY}\n`)
console.log('public/favicon.svg')

const outputs: [string, string, number][] = [
  ['icon-192.png', ANY, 192],
  ['icon-512.png', ANY, 512],
  ['maskable-512.png', MASKABLE, 512],
  ['apple-touch-icon.png', MASKABLE, 180],
]

const browser = await chromium.launch()
try {
  for (const [name, svg, size] of outputs) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    )
    await page.screenshot({ path: `public/icons/${name}`, omitBackground: true })
    await page.close()
    console.log(`public/icons/${name}`)
  }
} finally {
  await browser.close()
}

// Renders the PWA icons in public/icons/ from the favicon design: node scripts/make-icons.ts
// Uses Playwright's Chromium (already a dev dependency), so no image tooling is needed.
import { chromium } from '@playwright/test'

const GLYPH =
  '<path d="M14 18h36L37 34v12l-10 4V34z" fill="#fff"/>' +
  '<circle cx="22" cy="50" r="2.5" fill="#fff" opacity=".7"/>' +
  '<circle cx="31" cy="55" r="2" fill="#fff" opacity=".5"/>'

// "any": rounded square like the favicon. "maskable": full bleed, glyph inside the 80% safe zone.
const ANY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3b6cf6"/>${GLYPH}</svg>`
const MASKABLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#3b6cf6"/><g transform="translate(32 34) scale(.68) translate(-32 -36)">${GLYPH}</g></svg>`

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

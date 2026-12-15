/**
 * B안 · 말랑 스티커 board. `?theme=dark` starts dark, `?static=1` renders every final state with
 * no entrances, counters or autoplay (screenshots).
 */
import { installPress, replayUnits, startUnits, STATIC } from './motion.js'
import { setupDeck, setupWelcome } from './deck-b.js'
import {
  setupHome,
  setupInsights,
  setupLogos,
  setupParts,
  setupPlan,
  setupResult,
} from './screens.js'

const root = document.documentElement
const params = new URLSearchParams(location.search)

function setTheme(theme) {
  root.dataset.theme = theme
  for (const b of document.querySelectorAll('[data-theme-set]')) {
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme))
  }
  document.dispatchEvent(new CustomEvent('b-theme'))
}
setTheme(params.get('theme') === 'dark' ? 'dark' : 'light')
for (const b of document.querySelectorAll('[data-theme-set]')) {
  b.addEventListener('click', () => setTheme(b.dataset.themeSet))
}

const screen = (id) => document.querySelector(`#${id} .screen`)

setupLogos()
setupWelcome(screen('s-welcome'))
setupHome(screen('s-home'))
setupPlan(screen('s-plan'))
const deck = setupDeck(screen('s-deck'))
setupResult(screen('s-result'))
setupInsights(screen('s-insights'))
setupParts(document.querySelector('#parts'))
installPress()

document.querySelector('[data-replay]').addEventListener('click', () => replayUnits())

// Fonts first, so entrance measurements and the first frame use Bagel Fat One.
const ready = document.fonts?.ready ?? Promise.resolve()
Promise.race([ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
  startUnits()
  root.classList.remove('b-boot')
})

if (STATIC) root.dataset.static = '1'
// For quick checks from the console and Playwright.
window.__b = { deck }

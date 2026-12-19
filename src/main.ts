import { mount } from 'svelte'
// Pretendard (OFL-1.1), bundled and served from our own origin: no font CDN.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import { captureSignInResult } from './lib/auth'
import { getDesign } from './lib/design'
import { applyTheme, getTheme } from './lib/theme'
import { initLocale, t } from './lib/i18n.svelte'
import { appToast } from './lib/app-toast.svelte'

// Before mounting, so the first frame already has the chosen theme, design and language. Korean
// is in the bundle; another language is one small chunk. Both designs share the components
// (src/ui, which branch on lib/design.ts's CLASSIC); each design's stylesheet (and the arcade's
// display face and press set-up) is a chunk of its own and only the chosen one loads; the service
// worker precaches both.
applyTheme(getTheme())
// Shared components style the classic design under [data-design='classic'] (lib/design.ts).
document.documentElement.dataset.design = getDesign()
// Back from Google sign-in (?signin=…): read it before the app routes by hash, and drop it from
// the address so a reload does not repeat it.
captureSignInResult()
const [{ default: App }] = await Promise.all([
  getDesign() === 'classic' ? import('./classic/index') : import('./arcade'),
  initLocale(),
])

// Safety net: a promise nobody handled (a save that failed, say) still gets a word on screen
// instead of failing silently. The browser logs the error itself; nothing is logged here.
window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
  if (e.reason instanceof DOMException && e.reason.name === 'AbortError') return
  appToast.show(t('common.unexpectedError'))
})

const app = mount(App, {
  target: document.getElementById('app')!,
})

// Offline app shell (built sw.js only; needs https or localhost). Never in the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  })
}

export default app

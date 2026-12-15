import { mount } from 'svelte'
// Pretendard (OFL-1.1), bundled and served from our own origin: no font CDN.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
// Jua (OFL-1.1): the display face for titles and numbers, bundled the same way.
import '@fontsource/jua/index.css'
import './app.css'
import App from './App.svelte'
import { captureSignInResult } from './lib/auth'
import { applyTheme, getTheme } from './lib/theme'
import { initLocale } from './lib/i18n.svelte'
import { installMotion } from './lib/motion'
import { installPress } from './lib/press'

// Before mounting, so the first frame already has the chosen theme and language. Korean is in
// the bundle; another language is one small chunk (precached by the service worker).
applyTheme(getTheme())
// Back from Google sign-in (?signin=…): read it before the app routes by hash, and drop it from
// the address so a reload does not repeat it.
captureSignInResult()
installMotion()
installPress()
await initLocale()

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

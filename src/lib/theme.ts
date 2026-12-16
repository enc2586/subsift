/**
 * Light / dark theme. 'system' follows prefers-color-scheme; 'light' and 'dark' override it by
 * setting data-theme on <html>, which pins color-scheme (app.css tokens use light-dark()).
 *
 * Kept in localStorage rather than IndexedDB so it can be applied synchronously before the first
 * render, without a flash of the other theme.
 */
import { getDesign } from './design'

export type Theme = 'system' | 'light' | 'dark'

export const THEME_KEY = 'subsift-theme'

/** Browser chrome colour per scheme: the same as --bg in each design's app.css. */
const THEME_COLOR = {
  arcade: { light: '#ffffff', dark: '#121a21' },
  classic: { light: '#fafafa', dark: '#09090b' },
} as const

function isTheme(v: unknown): v is Theme {
  return v === 'system' || v === 'light' || v === 'dark'
}

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return isTheme(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  const colors = THEME_COLOR[getDesign()]
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  // index.html has one theme-color meta per scheme; a pinned theme makes only its own one match.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const scheme = meta.dataset.scheme === 'dark' ? 'dark' : 'light'
    meta.content = colors[scheme]
    meta.media =
      theme === 'system'
        ? `(prefers-color-scheme: ${scheme})`
        : theme === scheme
          ? 'all'
          : 'not all'
  }
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage blocked: the theme still applies until the page is reloaded.
  }
  applyTheme(theme)
}

/** "데이터 모두 삭제": nothing of ours stays on the device. */
export function clearTheme(): void {
  setTheme('system')
}

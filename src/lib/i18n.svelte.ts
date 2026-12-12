/**
 * The app's current language, reactive. Components call `t(...)` (or `l()` for the formatters) in
 * markup; reading them subscribes the markup to the locale, so switching language re-renders
 * without a reload.
 *
 * Korean ships in the main bundle (it is the default and the fallback); other catalogs are
 * loaded on demand before they become current, so `t` stays synchronous.
 *
 * The choice ('auto' or a locale) lives in localStorage like the theme, so it applies before the
 * first render. 'auto' follows `navigator.languages`.
 */
import { createI18n, detectLocale, isLocale, KO, setActiveI18n } from './i18n/core'
import type { Catalog, I18n, Locale, MessageKey, Msg, ParamArgs } from './i18n/core'

export type LocalePref = 'auto' | Locale

export const LOCALE_KEY = 'subsift-locale'

const loaders: Record<Exclude<Locale, 'ko'>, () => Promise<Catalog>> = {
  en: () => import('./i18n/en').then((m) => m.default),
}

/** A plain cache, not state: `current` is what markup subscribes to. */
const loaded: Partial<Record<Locale, I18n>> = { ko: KO }

let current = $state.raw<I18n>(KO)

/** The current language's translator and formatters. */
export function l(): I18n {
  return current
}

export function locale(): Locale {
  return current.locale
}

export function t<K extends MessageKey>(key: K, ...args: ParamArgs<K>): string {
  return current.t(key, ...args)
}

/** Translates a message a pure module returned. */
export function tm(m: Msg | string): string {
  return current.text(m)
}

/** Display text for a caught error. */
export function errorText(e: unknown): string {
  return current.error(e)
}

export function getLocalePref(): LocalePref {
  try {
    const v = localStorage.getItem(LOCALE_KEY)
    return isLocale(v) ? v : 'auto'
  } catch {
    return 'auto'
  }
}

export function resolveLocale(pref: LocalePref): Locale {
  if (pref !== 'auto') return pref
  return detectLocale(typeof navigator === 'undefined' ? undefined : navigator.languages)
}

export async function loadLocale(loc: Locale): Promise<I18n> {
  return (loaded[loc] ??= createI18n(loc, await loaders[loc as Exclude<Locale, 'ko'>]()))
}

function apply(i: I18n): void {
  current = i
  setActiveI18n(i)
  if (typeof document !== 'undefined') document.documentElement.lang = i.locale
}

/** Before the first render: the saved choice, else the browser's languages. */
export async function initLocale(): Promise<void> {
  const loc = resolveLocale(getLocalePref())
  try {
    apply(await loadLocale(loc))
  } catch {
    // A catalog that fails to load (offline before the chunk was cached) leaves Korean.
    apply(KO)
  }
}

export async function setLocalePref(pref: LocalePref): Promise<void> {
  const i = await loadLocale(resolveLocale(pref))
  try {
    if (pref === 'auto') localStorage.removeItem(LOCALE_KEY)
    else localStorage.setItem(LOCALE_KEY, pref)
  } catch {
    // Storage blocked: the language still applies until the page is reloaded.
  }
  apply(i)
}

export type { I18n, Locale, MessageKey, Msg, PlainKey } from './i18n/core'
export { boldParts, LOCALE_NAMES, LOCALES, LocalizedError, msg } from './i18n/core'

/**
 * Translation core. Pure: no DOM, no Svelte, no storage, so Node tests and the parse worker can
 * use it.
 *
 * Catalogs are flat objects (`'settings.theme': '테마'`). `ko.ts` is the source of truth; every
 * other locale has the same keys (`Catalog`), so a missing key is a type error. A message is a
 * template with `{name}` placeholders, or, for counts, plural forms keyed by `Intl.PluralRules`
 * category (`{ one: '{n} channel', other: '{n} channels' }`, chosen by the `n` param).
 *
 * Number params are formatted for the locale (thousands separators); pass years, IDs and anything
 * already formatted as strings.
 */
import ko from './ko'
import { compactKo, count, MONTH_DAYS } from '../format'
import { isMsg, LocalizedError, setErrorText } from './msg'
import type { Msg } from './msg'

export { isMsg, LocalizedError, msg } from './msg'
export type { Msg } from './msg'

export const LOCALES = ['ko', 'en'] as const
export type Locale = (typeof LOCALES)[number]

export const LOCALE_NAMES: Record<Locale, string> = { ko: '한국어', en: 'English' }

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }
export type Message = string | PluralForms

type KoCatalog = typeof ko
export type MessageKey = keyof KoCatalog
/** What every locale must provide: the same keys as ko, each a template or plural forms. */
export type Catalog = { readonly [K in MessageKey]: Message }

type Placeholders<S> = S extends `${string}{${infer P}}${infer Rest}`
  ? P | Placeholders<Rest>
  : never
type MessageText<M> = M extends string ? M : M extends PluralForms ? M[keyof M] : never
/** Placeholder names of a key, read from the Korean template. */
export type ParamName<K extends MessageKey> = Placeholders<MessageText<KoCatalog[K]>>
/** A param: text, a number (formatted for the locale), or a nested message. */
export type ParamValue = string | number | Msg
export type Params<K extends MessageKey> = { [P in ParamName<K>]: ParamValue }

/** Keys whose message takes no params (handy for tables of labels). */
export type PlainKey = {
  [K in MessageKey]: [ParamName<K>] extends [never] ? K : never
}[MessageKey]

/** Rest args of `t`: none when the message has no placeholders. */
export type ParamArgs<K extends MessageKey> = [ParamName<K>] extends [never]
  ? [params?: Record<string, never>]
  : [params: Params<K>]

export type Translate = <K extends MessageKey>(key: K, ...args: ParamArgs<K>) => string

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v)
}

/** Browser languages → app locale: any Korean tag → ko, everything else → en. */
export function detectLocale(languages: readonly string[] | undefined): Locale {
  const first = languages?.find((l) => typeof l === 'string' && l.length > 0)
  if (!first) return 'ko'
  return /^ko\b/i.test(first) ? 'ko' : 'en'
}

const PLACEHOLDER = /\{(\w+)\}/g

/**
 * Splits translated text on `**bold**` markers so markup can render emphasis as elements, never
 * as HTML: `'Check **history**'` → `[{ text: 'Check ', bold: false }, { text: 'history', bold: true }]`.
 */
export function boldParts(text: string): { text: string; bold: boolean }[] {
  return text
    .split('**')
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((p) => p.text !== '')
}

/** A marker to pass as a `{name}` param so `slotParts` can find where the value goes. */
export function slot(name: string): string {
  return `\u0001${name}\u0001`
}

/**
 * Splits translated text on `slot()` markers so markup can put an element (a link) where the
 * param was, never as HTML: `t('consent.line', { terms: slot('terms') })` →
 * `[{ text: 'By starting, you agree to the ' }, { slot: 'terms' }, …]`.
 */
export function slotParts(text: string): ({ text: string } | { slot: string })[] {
  return text
    .split('\u0001')
    .map((part, i) => (i % 2 === 1 ? { slot: part } : { text: part }))
    .filter((p) => !('text' in p) || p.text !== '')
}

export interface I18n {
  readonly locale: Locale
  /** BCP 47 tag for Intl and `<html lang>`. */
  readonly tag: string
  readonly t: Translate
  /** Translates a `Msg` (or passes plain strings through). */
  text(m: Msg | string): string
  /** Text for an error: catalog text for a `LocalizedError`, else its message. */
  error(e: unknown): string
  /** Integer with grouping: 12345 → "12,345". */
  count(n: number): string
  /** Locale-formatted number param (grouping, up to one decimal). */
  num(n: number): string
  /** Large counts like YouTube shows them: "1.2만" / "1.2K". */
  compact(n: number): string
  /**
   * Coarse relative time from `from` back to `now`: today, yesterday, N days / weeks / months /
   * years ago. A `from` after `now` counts as today.
   */
  relative(from: number, now: number): string
  /** Duration in hours and minutes: "12시간 30분" / "12 hr 30 min". */
  duration(sec: number): string
  /** Narrow duration for tiles: "10분", "1.7시간" / "10 min", "1.7 hr". */
  shortDuration(sec: number): string
  /** Month key (`year * 12 + month0`) → "2026년 12월" / "Dec 2026". */
  month(key: number): string
  /** Month key → narrow label for tiles: "26.12" / "Dec 26". */
  monthShort(key: number): string
  /** Month key → the month alone, for chart bars: "12월" / "Dec". */
  monthName(key: number): string
  /** Date or date-time with Intl options (in the runtime's time zone unless given). */
  date(ms: number, opts?: Intl.DateTimeFormatOptions): string
}

const DAY = 86_400_000

export function createI18n(locale: Locale, catalog: Catalog): I18n {
  const tag = locale === 'ko' ? 'ko-KR' : 'en-US'
  const plurals = new Intl.PluralRules(tag)
  const numFmt = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 })
  const fallback = ko as Catalog
  const dateFmts = new Map<string, Intl.DateTimeFormat>()
  const dateFmt = (opts: Intl.DateTimeFormatOptions) => {
    const k = JSON.stringify(opts)
    let f = dateFmts.get(k)
    if (!f) dateFmts.set(k, (f = new Intl.DateTimeFormat(tag, opts)))
    return f
  }

  const num = (n: number) => numFmt.format(n)

  const format = (key: string, params?: Record<string, ParamValue>): string => {
    const m: Message | undefined =
      (catalog as Record<string, Message>)[key] ?? (fallback as Record<string, Message>)[key]
    if (m === undefined) return key
    let template: string
    if (typeof m === 'string') template = m
    else {
      const n = Number(params?.n)
      const cat = Number.isFinite(n) ? plurals.select(n) : 'other'
      template = m[cat] ?? m.other
    }
    if (!params) return template
    return template.replace(PLACEHOLDER, (whole, name: string) => {
      const v = params[name]
      if (v === undefined) return whole
      if (typeof v === 'number') return num(v)
      return typeof v === 'string' ? v : format(v.key, v.params)
    })
  }

  const t = ((key: MessageKey, params?: Record<string, ParamValue>) =>
    format(key, params)) as Translate

  const text = (m: Msg | string) => (typeof m === 'string' ? m : format(m.key, m.params))

  const compactFmt =
    locale === 'ko'
      ? null
      : new Intl.NumberFormat(tag, {
          notation: 'compact',
          maximumFractionDigits: 1,
          roundingMode: 'trunc',
        } as Intl.NumberFormatOptions)

  const monthDate = (key: number) => Date.UTC(Math.floor(key / 12), key % 12, 15)

  const self: I18n = {
    locale,
    tag,
    t,
    text,
    error(e) {
      if (e instanceof LocalizedError) return text(e.msg)
      if (isMsg(e)) return text(e)
      return e instanceof Error ? e.message : String(e)
    },
    count,
    num,
    compact(n) {
      if (compactFmt === null) return compactKo(n)
      if (!Number.isFinite(n) || n < 0) return '0'
      return compactFmt.format(n < 1_000 ? Math.round(n) : n)
    },
    relative(from, now) {
      const days = Math.floor((now - from) / DAY)
      if (days < 1) return t('time.today')
      if (days === 1) return t('time.yesterday')
      if (days < 7) return t('time.daysAgo', { n: days })
      if (days < 30) return t('time.weeksAgo', { n: Math.floor(days / 7) })
      if (days < 365) return t('time.monthsAgo', { n: Math.max(1, Math.floor(days / MONTH_DAYS)) })
      return t('time.yearsAgo', { n: Math.floor(days / 365) })
    },
    duration(sec) {
      if (!Number.isFinite(sec) || sec <= 0) return t('time.minutes', { n: 0 })
      if (sec < 60) return t('time.underMinute')
      const totalMin = Math.round(sec / 60)
      const h = Math.floor(totalMin / 60)
      const m = totalMin % 60
      if (h === 0) return t('time.minutes', { n: m })
      return m === 0 ? t('time.hours', { n: h }) : t('time.hoursMinutes', { h, m })
    },
    shortDuration(sec) {
      if (!Number.isFinite(sec) || sec <= 0) return t('time.minutes', { n: 0 })
      const min = Math.round(sec / 60)
      if (min < 1) return t('time.underMinute')
      if (min < 60) return t('time.minutes', { n: min })
      const h = sec / 3600
      return t('time.hoursShort', { n: h < 10 ? Math.round(h * 10) / 10 : Math.round(h) })
    },
    month(key) {
      return dateFmt({
        year: 'numeric',
        month: locale === 'ko' ? 'long' : 'short',
        timeZone: 'UTC',
      }).format(monthDate(key))
    },
    monthShort(key) {
      if (locale === 'ko') return `${String(Math.floor(key / 12)).slice(2)}.${(key % 12) + 1}.`
      return dateFmt({ year: '2-digit', month: 'short', timeZone: 'UTC' }).format(monthDate(key))
    },
    monthName(key) {
      return dateFmt({ month: 'short', timeZone: 'UTC' }).format(monthDate(key))
    },
    date(ms, opts = { year: 'numeric', month: 'short', day: 'numeric' }) {
      return dateFmt(opts).format(ms)
    },
  }
  return self
}

/** Korean, the default and the fallback for every other locale. */
export const KO: I18n = createI18n('ko', ko)

// `LocalizedError.message` (logs, tests) reads Korean once the catalog is loaded.
setErrorText((m) => KO.text(m))

let active: I18n = KO

/**
 * The current language for plain modules that build one-off text (error messages, run summaries)
 * and cannot subscribe to Svelte state. `i18n.svelte.ts` keeps it in step with the UI.
 */
export function activeI18n(): I18n {
  return active
}

export function setActiveI18n(i: I18n): void {
  active = i
}

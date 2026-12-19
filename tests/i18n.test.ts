import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  boldParts,
  createI18n,
  detectLocale,
  isLocale,
  KO,
  LocalizedError,
  msg,
  slot,
  slotParts,
} from '../src/lib/i18n/core'
import type { Catalog, Message, MessageKey } from '../src/lib/i18n/core'
import ko from '../src/lib/i18n/ko'
import en from '../src/lib/i18n/en'

const EN = createI18n('en', en)
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 13, 12)

/** Placeholder names used anywhere in a message (all plural forms). */
function placeholders(m: Message): Set<string> {
  const texts = typeof m === 'string' ? [m] : Object.values(m)
  const out = new Set<string>()
  for (const s of texts) for (const [, name] of s.matchAll(/\{(\w+)\}/g)) out.add(name!)
  return out
}

describe('catalogs', () => {
  // Type level: `en.ts` is `satisfies Catalog`, so a missing or extra key fails `npm run check`.
  // Runtime: the same, plus placeholders, for catalogs built some other way.
  const koKeys = Object.keys(ko).sort()

  it('en has exactly the ko keys', () => {
    expect(Object.keys(en).sort()).toEqual(koKeys)
  })

  it('every key is used: it appears as a quoted literal outside the catalogs', () => {
    // Keys are always written whole (t('a.b'), or tables of full keys), never built from parts.
    const src = new URL('../src/', import.meta.url).pathname
    const code = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|svelte)$/.test(f) && !/^lib\/i18n\/(ko|en)\.ts$/.test(f))
      .map((f) => readFileSync(`${src}${f}`, 'utf8'))
      .join('\n')
    const unused = koKeys.filter((k) => !["'", '"', '`'].some((q) => code.includes(q + k + q)))
    expect(unused).toEqual([])
  })

  it('every en message uses only the params its ko message defines', () => {
    const bad: string[] = []
    for (const key of koKeys as MessageKey[]) {
      const allowed = placeholders(ko[key])
      for (const p of placeholders(en[key])) if (!allowed.has(p)) bad.push(`${key}: {${p}}`)
    }
    expect(bad).toEqual([])
  })

  it('plural forms always have `other`, and count with {n}', () => {
    for (const cat of [ko, en] as Catalog[]) {
      for (const [key, m] of Object.entries(cat)) {
        if (typeof m === 'string') continue
        expect(m.other, key).toBeTypeOf('string')
        expect(placeholders(m).has('n'), key).toBe(true)
      }
    }
  })

  it('no empty messages (except screen-reader-only prefixes, `…Sr`)', () => {
    for (const cat of [ko, en] as Catalog[]) {
      for (const [key, m] of Object.entries(cat)) {
        if (key.endsWith('Sr')) continue
        const texts = typeof m === 'string' ? [m] : Object.values(m)
        for (const s of texts) expect(s.trim().length, key).toBeGreaterThan(0)
      }
    }
  })

  it('English UI copy names the decisions Keep and Unsubscribe', () => {
    expect(EN.t('verdict.keep')).toBe('Keep')
    expect(EN.t('verdict.unsub')).toBe('Unsubscribe')
    expect(KO.t('verdict.keep')).toBe('유지')
    expect(KO.t('verdict.unsub')).toBe('구독 취소')
  })
})

describe('t', () => {
  it('interpolates params and formats numbers for the locale', () => {
    expect(KO.t('time.daysAgo', { n: 3 })).toBe('3일 전')
    expect(EN.t('time.daysAgo', { n: 3 })).toBe('3 days ago')
    expect(KO.t('unit.watches', { n: 12345 })).toBe('12,345회')
  })

  it('picks plural forms by `n`', () => {
    expect(EN.t('time.daysAgo', { n: 1 })).toBe('1 day ago')
    expect(EN.t('time.daysAgo', { n: 2 })).toBe('2 days ago')
    expect(EN.t('unit.watches', { n: 1 })).toBe('1 watch')
    expect(EN.t('unit.watches', { n: 1500 })).toBe('1,500 watches')
  })

  it('translates nested messages', () => {
    const inner = msg('archive.truncated')
    const outer = msg('parse.fileError', { name: 'a.zip', reason: inner })
    expect(EN.text(outer)).toContain('a.zip')
    expect(EN.text(outer)).toContain(EN.t('archive.truncated'))
    expect(KO.text(outer)).toContain(KO.t('archive.truncated'))
  })

  it('leaves unknown params in place and passes strings through', () => {
    const tAny = KO.t as (k: string, p?: Record<string, unknown>) => string
    expect(tAny('time.daysAgo', {})).toBe('{n}일 전')
    expect(KO.text('plain')).toBe('plain')
  })

  it('falls back to Korean, then to the key', () => {
    const partial = { 'time.today': 'today!' } as unknown as Catalog
    const x = createI18n('en', partial)
    expect(x.t('time.today')).toBe('today!')
    expect(x.t('time.yesterday')).toBe('어제')
    const tAny = x.t as (k: string) => string
    expect(tAny('no.such.key')).toBe('no.such.key')
  })

  it('msg drops empty params', () => {
    expect(msg('archive.truncated')).toEqual({ key: 'archive.truncated' })
    expect(msg('time.daysAgo', { n: 2 })).toEqual({ key: 'time.daysAgo', params: { n: 2 } })
  })
})

describe('LocalizedError', () => {
  it('keeps the message for any language and Korean text for logs', () => {
    const e = new LocalizedError(msg('archive.truncated'))
    expect(e.message).toBe(KO.t('archive.truncated'))
    expect(EN.error(e)).toBe(EN.t('archive.truncated'))
    expect(EN.error(new Error('raw'))).toBe('raw')
    expect(EN.error('text')).toBe('text')
  })
})

describe('detectLocale', () => {
  it('Korean tags → ko, anything else → en', () => {
    expect(detectLocale(['ko-KR', 'en-US'])).toBe('ko')
    expect(detectLocale(['ko'])).toBe('ko')
    expect(detectLocale(['KO-kr'])).toBe('ko')
    expect(detectLocale(['en-US', 'ko-KR'])).toBe('en')
    expect(detectLocale(['ja-JP'])).toBe('en')
    expect(detectLocale(['kok'])).toBe('en')
  })
  it('no languages → ko (the default)', () => {
    expect(detectLocale([])).toBe('ko')
    expect(detectLocale(undefined)).toBe('ko')
  })
  it('isLocale', () => {
    expect(isLocale('en')).toBe(true)
    expect(isLocale('fr')).toBe(false)
    expect(isLocale(null)).toBe(false)
  })
})

describe('boldParts', () => {
  it('splits on ** without HTML', () => {
    expect(boldParts('Check **history** and **subs**.')).toEqual([
      { text: 'Check ', bold: false },
      { text: 'history', bold: true },
      { text: ' and ', bold: false },
      { text: 'subs', bold: true },
      { text: '.', bold: false },
    ])
    expect(boldParts('<b>x</b>')).toEqual([{ text: '<b>x</b>', bold: false }])
  })
})

describe('slotParts', () => {
  it('finds where each slot param went, without HTML', () => {
    const i = createI18n('ko', ko)
    const text = i.t('consent.line', { terms: slot('terms'), privacy: slot('privacy') })
    const parts = slotParts(text)
    expect(parts.filter((p) => 'slot' in p)).toEqual([{ slot: 'terms' }, { slot: 'privacy' }])
    expect(parts[0]).toEqual({ text: '시작하면 ' })
    expect(slotParts('<a>x</a>')).toEqual([{ text: '<a>x</a>' }])
  })
})

describe('formatters', () => {
  const ago = (i: typeof KO, days: number) => i.relative(NOW - days * DAY, NOW)

  it('relative time', () => {
    expect([0, 1, 3, 14, 60, 800].map((d) => ago(KO, d))).toEqual([
      '오늘',
      '어제',
      '3일 전',
      '2주 전',
      '1개월 전',
      '2년 전',
    ])
    expect([0, 1, 3, 7, 60, 400].map((d) => ago(EN, d))).toEqual([
      'today',
      'yesterday',
      '3 days ago',
      '1 week ago',
      '1 month ago',
      '1 year ago',
    ])
  })

  it('durations (Korean unchanged)', () => {
    expect(KO.duration(45_000)).toBe('12시간 30분')
    expect(KO.duration(2_700)).toBe('45분')
    expect(KO.duration(3_600)).toBe('1시간')
    expect(KO.duration(30)).toBe('1분 미만')
    expect(KO.duration(0)).toBe('0분')
    expect(EN.duration(45_000)).toBe('12 hr 30 min')
    expect(EN.duration(2_700)).toBe('45 min')
    expect(EN.shortDuration(6_000)).toBe('1.7 hr')
    expect(EN.shortDuration(36_000_000)).toBe('10,000 hr')
  })

  it('compact counts', () => {
    expect(KO.compact(12_345)).toBe('1.2만')
    expect(EN.compact(987)).toBe('987')
    expect(EN.compact(1_234)).toBe('1.2K')
    expect(EN.compact(1_299_999)).toBe('1.2M')
    expect(EN.compact(-1)).toBe('0')
  })

  it('months', () => {
    const dec2026 = 2026 * 12 + 11
    expect(KO.month(dec2026)).toBe('2026년 12월')
    expect(KO.monthShort(dec2026)).toBe('26.12.')
    expect(EN.month(dec2026)).toBe('Dec 2026')
    expect(EN.monthShort(dec2026)).toBe('Dec 26')
  })
})

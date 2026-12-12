import { describe, expect, it } from 'vitest'
import { clock, compactKo, count, hueOf, initial, pct, ymd } from '../src/lib/format'
import { KO } from '../src/lib/i18n/core'

// Relative time and durations moved to the i18n formatters; Korean output must not change.
const relativeKo = KO.relative
const shortDuration = KO.shortDuration

const DAY = 86_400_000
const NOW = Date.UTC(2024, 5, 15, 12)

describe('relativeKo', () => {
  const ago = (days: number, extraMs = 0) => relativeKo(NOW - days * DAY - extraMs, NOW)

  it('today and yesterday', () => {
    expect(ago(0)).toBe('오늘')
    expect(ago(0, DAY - 1)).toBe('오늘')
    expect(ago(1)).toBe('어제')
  })
  it('future counts as today', () => {
    expect(relativeKo(NOW + 5 * DAY, NOW)).toBe('오늘')
  })
  it('days', () => {
    expect(ago(2)).toBe('2일 전')
    expect(ago(6)).toBe('6일 전')
  })
  it('weeks', () => {
    expect(ago(7)).toBe('1주 전')
    expect(ago(21)).toBe('3주 전')
    expect(ago(29)).toBe('4주 전')
  })
  it('months', () => {
    expect(ago(30)).toBe('1개월 전')
    expect(ago(152)).toBe('4개월 전')
    expect(ago(155)).toBe('5개월 전')
    expect(ago(364)).toBe('11개월 전')
  })
  it('years', () => {
    expect(ago(365)).toBe('1년 전')
    expect(ago(729)).toBe('1년 전')
    expect(ago(730)).toBe('2년 전')
  })
})

describe('count', () => {
  it('adds thousands separators', () => {
    expect(count(0)).toBe('0')
    expect(count(999)).toBe('999')
    expect(count(1000)).toBe('1,000')
    expect(count(1234567)).toBe('1,234,567')
    expect(count(-12345)).toBe('-12,345')
  })
  it('rounds and guards', () => {
    expect(count(1234.6)).toBe('1,235')
    expect(count(NaN)).toBe('0')
  })
})

describe('pct', () => {
  it('one decimal, trailing .0 dropped', () => {
    expect(pct(0.0213)).toBe('2.1%')
    expect(pct(0.5)).toBe('50%')
    expect(pct(1)).toBe('100%')
    expect(pct(0.0005)).toBe('0.1%')
  })
  it('zero and tiny', () => {
    expect(pct(0)).toBe('0%')
    expect(pct(0.0001)).toBe('<0.1%')
    expect(pct(NaN)).toBe('0%')
  })
})

describe('ymd', () => {
  it('formats in UTC with offset 0', () => {
    expect(ymd(Date.UTC(2024, 0, 5, 23, 30), 0)).toBe('2024-01-05')
  })
  it('applies the timezone offset', () => {
    // 23:30 UTC on Jan 5 is Jan 6 in KST (+9h).
    expect(ymd(Date.UTC(2024, 0, 5, 23, 30), 540)).toBe('2024-01-06')
    expect(ymd(Date.UTC(2024, 0, 1, 2), -300)).toBe('2023-12-31')
  })
})

describe('initial', () => {
  it('takes the first grapheme', () => {
    expect(initial('침착맨')).toBe('침')
    expect(initial('  veritasium')).toBe('V')
    expect(initial('👨‍👩‍👧 family')).toBe('👨‍👩‍👧')
    expect(initial('')).toBe('?')
  })
})

describe('hueOf', () => {
  it('is deterministic and in range', () => {
    const a = hueOf('UCabcdefghijklmnopqrstuv')
    expect(hueOf('UCabcdefghijklmnopqrstuv')).toBe(a)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThan(360)
    expect(hueOf('UCabcdefghijklmnopqrstuw')).not.toBe(a)
  })
})

describe('compactKo', () => {
  it('formats like YouTube in Korean', () => {
    expect(compactKo(0)).toBe('0')
    expect(compactKo(987)).toBe('987')
    expect(compactKo(1_234)).toBe('1.2천')
    expect(compactKo(9_999)).toBe('9.9천')
    expect(compactKo(12_345)).toBe('1.2만')
    expect(compactKo(123_456)).toBe('12만')
    expect(compactKo(99_999_999)).toBe('9999만')
    expect(compactKo(123_456_789)).toBe('1.2억')
    expect(compactKo(1_000)).toBe('1천')
    expect(compactKo(NaN)).toBe('0')
  })
})

describe('clock', () => {
  it('formats video lengths', () => {
    expect(clock(5)).toBe('0:05')
    expect(clock(75)).toBe('1:15')
    expect(clock(3723)).toBe('1:02:03')
  })
})

describe('shortDuration', () => {
  it('fits a small tile', () => {
    expect(shortDuration(0)).toBe('0분')
    expect(shortDuration(20)).toBe('1분 미만')
    expect(shortDuration(600)).toBe('10분')
    expect(shortDuration(3600)).toBe('1시간')
    expect(shortDuration(6000)).toBe('1.7시간')
    expect(shortDuration(260_000)).toBe('72시간')
    expect(shortDuration(36_000_000)).toBe('10,000시간')
  })
})

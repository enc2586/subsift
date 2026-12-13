import { describe, expect, it } from 'vitest'
import { pacificDay } from '../../cloud/channel-cache.ts'
import { parseIsoDuration } from '../../cloud/youtube.ts'

describe('parseIsoDuration', () => {
  it('parses common forms', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723)
    expect(parseIsoDuration('PT45S')).toBe(45)
    expect(parseIsoDuration('PT10M')).toBe(600)
    expect(parseIsoDuration('P1DT2H')).toBe(93600)
    expect(parseIsoDuration('PT0S')).toBe(0)
    expect(parseIsoDuration('P0D')).toBe(0)
  })
  it('rejects garbage', () => {
    expect(parseIsoDuration('')).toBeNull()
    expect(parseIsoDuration(undefined)).toBeNull()
    expect(parseIsoDuration('P')).toBeNull()
    expect(parseIsoDuration('PT')).toBeNull()
    expect(parseIsoDuration('abc')).toBeNull()
  })
})

describe('pacificDay', () => {
  it('uses the Pacific calendar day', () => {
    // 2026-12-12 07:30 UTC = 2026-12-11 23:30 PST; 08:30 UTC = 00:30 PST next day
    expect(pacificDay(Date.UTC(2026, 11, 12, 7, 30))).toBe('2026-12-11')
    expect(pacificDay(Date.UTC(2026, 11, 12, 8, 30))).toBe('2026-12-12')
  })
})

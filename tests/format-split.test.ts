import { describe, expect, it } from 'vitest'
import { formatLean, formatOf, summarizeFormatSplit } from '../src/lib/format-split'

describe('format split', () => {
  const e = { isShorts: false }

  it('classifies by length, counting live streams (0 s) as long-form', () => {
    expect(formatOf(e, 180)).toBe('short')
    expect(formatOf(e, 181)).toBe('long')
    expect(formatOf(e, 0)).toBe('long')
    expect(formatOf(e, null)).toBe('unknown')
    expect(formatOf(e, undefined)).toBe('unknown')
    expect(formatOf({ isShorts: true }, undefined)).toBe('short')
  })

  it('says which side leads, or nothing when no length is known', () => {
    expect(formatLean({ short: 2, long: 1 })).toBe('short')
    expect(formatLean({ short: 1, long: 2 })).toBe('long')
    expect(formatLean({ short: 1, long: 1 })).toBe('even')
    expect(formatLean({ short: 0, long: 0 })).toBeNull()
  })

  it('summarizes rows using the first row with classified watches as lead', () => {
    expect(
      summarizeFormatSplit([
        { label: '최근 1년', short: 0, long: 0, total: 5 },
        { label: '전체', short: 3, long: 1, total: 6 },
      ]),
    ).toEqual({
      lead: {
        label: '전체',
        short: 3,
        long: 1,
        total: 6,
        known: 4,
        unknown: 2,
        shortRatio: 0.75,
      },
      lean: 'short',
      rows: [
        {
          label: '최근 1년',
          short: 0,
          long: 0,
          total: 5,
          known: 0,
          unknown: 5,
          shortRatio: null,
        },
        {
          label: '전체',
          short: 3,
          long: 1,
          total: 6,
          known: 4,
          unknown: 2,
          shortRatio: 0.75,
        },
      ],
    })
  })

  it('returns null when no row has classified watches', () => {
    expect(summarizeFormatSplit([{ label: '전체', short: 0, long: 0, total: 10 }])).toBeNull()
  })
})

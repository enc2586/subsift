import { describe, expect, it } from 'vitest'
import { importHealth } from '../src/lib/import-health'

const counts = (total: number, kept: number, unknownChannel: number) => ({
  counts: { total, kept, unknownChannel },
})

describe('importHealth', () => {
  it.each([
    ['the fake Korean export', counts(307, 253, 15), 'ok'],
    ['an empty history file', counts(0, 0, 0), 'unreadable'],
    ['only music and ads', counts(40, 0, 0), 'unreadable'],
    ['unknown dates (the Japanese repro)', counts(307, 0, 268), 'unreadable'],
    ['most entries without a channel', counts(100, 40, 51), 'unreadable'],
    ['exactly half without a channel', counts(100, 50, 50), 'ok'],
    ['a few removed videos', counts(100, 90, 10), 'ok'],
  ] as const)('%s → %s', (_, result, want) => {
    expect(importHealth(result)).toBe(want)
  })
})

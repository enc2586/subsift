import { describe, expect, it } from 'vitest'
import type { DecisionRecord } from '../src/lib/db'
import {
  decisionsToJson,
  exportFileName,
  parseDecisionsJson,
  unsubChannels,
  unsubCsv,
  unsubLinksText,
} from '../src/lib/export'
import { ch } from './channel-fixture'
// LocalizedError.message reads Korean once the catalog is loaded (the app always loads it).
import '../src/lib/i18n/core'

const uc = (n: number) => 'UC' + String(n).padStart(22, '0')
const rec = (id: string, decision: DecisionRecord['decision'], at: number): DecisionRecord => ({
  channelId: id,
  decision,
  at,
})
const dmap = (...rs: DecisionRecord[]) => new Map(rs.map((r) => [r.channelId, r]))

function chan(n: number, title = `chan ${n}`, http = false) {
  const c = ch(uc(n))
  c.title = title
  c.url = `${http ? 'http' : 'https'}://www.youtube.com/channel/${uc(n)}`
  return c
}

describe('links', () => {
  const channels = [chan(1, 'a', true), chan(2), chan(3, 'c', true), chan(4)]
  const decisions = dmap(
    rec(uc(1), 'unsub', 30),
    rec(uc(2), 'keep', 10),
    rec(uc(3), 'unsub', 20),
    rec(uc(4), 'skip', 5),
  )

  it('orders by decision time and normalizes to https', () => {
    expect(unsubChannels(channels, decisions).map((c) => c.channelId)).toEqual([uc(3), uc(1)])
    expect(unsubLinksText(channels, decisions)).toBe(
      `https://www.youtube.com/channel/${uc(3)}\nhttps://www.youtube.com/channel/${uc(1)}\n`,
    )
  })

  it('is empty without unsub decisions', () => {
    expect(unsubLinksText(channels, new Map())).toBe('')
  })
})

describe('csv', () => {
  it('has BOM, header, CRLF and RFC 4180 quoting', () => {
    const channels = [chan(1, 'a, b'), chan(2, 'say "hi"'), chan(3, 'two\nlines'), chan(4, 'plain')]
    const decisions = dmap(
      rec(uc(1), 'unsub', 1),
      rec(uc(2), 'unsub', 2),
      rec(uc(3), 'unsub', 3),
      rec(uc(4), 'unsub', 4),
    )
    const csv = unsubCsv(channels, decisions)
    expect(csv.startsWith('﻿channel_id,channel_url,channel_title,decided_at\r\n')).toBe(true)
    const iso = (n: number) => new Date(n).toISOString()
    const url = (n: number) => `https://www.youtube.com/channel/${uc(n)}`
    expect(csv.slice(1)).toBe(
      [
        'channel_id,channel_url,channel_title,decided_at',
        `${uc(1)},${url(1)},"a, b",${iso(1)}`,
        `${uc(2)},${url(2)},"say ""hi""",${iso(2)}`,
        `${uc(3)},${url(3)},"two\nlines",${iso(3)}`,
        `${uc(4)},${url(4)},plain,${iso(4)}`,
        '',
      ].join('\r\n'),
    )
  })

  it('header only when nothing is picked', () => {
    expect(unsubCsv([], new Map())).toBe('﻿channel_id,channel_url,channel_title,decided_at\r\n')
  })
})

describe('decisions json', () => {
  const channels = [chan(1), chan(2), chan(3)]
  const decisions = dmap(rec(uc(1), 'keep', 5), rec(uc(3), 'unsub', 7))

  it('round trips and only includes decided channels', () => {
    const json = decisionsToJson(channels, decisions, Date.UTC(2026, 0, 2))
    const file = JSON.parse(json)
    expect(file.app).toBe('subsift')
    expect(file.version).toBe(1)
    expect(file.exportedAt).toBe('2026-01-02T00:00:00.000Z')
    expect(file.channels.map((c: { channelId: string }) => c.channelId)).toEqual([uc(1), uc(3)])
    expect(parseDecisionsJson(json)).toEqual([...decisions.values()])
  })

  const valid = () => ({ app: 'subsift', version: 1, decisions: [rec(uc(1), 'keep', 1)] })
  const bad = (v: unknown) => () =>
    parseDecisionsJson(typeof v === 'string' ? v : JSON.stringify(v))

  it('rejects malformed input with Korean messages', () => {
    const korean = /[가-힣]/
    expect(bad('not json{')).toThrow(korean)
    expect(bad([])).toThrow(korean)
    expect(bad({ ...valid(), app: 'other' })).toThrow(korean)
    expect(bad({ ...valid(), version: 2 })).toThrow(korean)
    expect(bad({ ...valid(), decisions: 'x' })).toThrow(korean)
    expect(bad({ ...valid(), decisions: [null] })).toThrow(korean)
    expect(bad({ ...valid(), decisions: [rec('UCshort', 'keep', 1)] })).toThrow(korean)
    expect(bad({ ...valid(), decisions: [rec(uc(1), 'nope' as 'keep', 1)] })).toThrow(korean)
    expect(bad({ ...valid(), decisions: [rec(uc(1), 'keep', NaN)] })).toThrow(korean)
    expect(bad({ ...valid(), decisions: [{ ...rec(uc(1), 'keep', 1), at: '1' }] })).toThrow(korean)
  })

  it('dedupes by channelId keeping the latest at', () => {
    const out = parseDecisionsJson(
      JSON.stringify({
        ...valid(),
        decisions: [rec(uc(1), 'keep', 5), rec(uc(1), 'unsub', 9), rec(uc(1), 'skip', 2)],
      }),
    )
    expect(out).toEqual([rec(uc(1), 'unsub', 9)])
  })
})

describe('exportFileName', () => {
  it('uses the local date', () => {
    const now = new Date(2026, 2, 5, 12).getTime()
    expect(exportFileName('links', now)).toBe('subsift-unsub-20260305.txt')
    expect(exportFileName('csv', now)).toBe('subsift-unsub-20260305.csv')
    expect(exportFileName('decisions', now)).toBe('subsift-decisions-20260305.json')
    expect(exportFileName('csv')).toMatch(/^subsift-unsub-\d{8}\.csv$/)
  })
})

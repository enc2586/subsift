import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { Zip, ZipDeflate, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseInputs, shouldKeep } from '../src/lib/parse-files'
import type { InputSource, Progress } from '../src/lib/parse-files'
import { KO as KO_I18N } from '../src/lib/i18n/core'

const fx = (p: string) => new URL(`./fixtures/${p}`, import.meta.url)
const have = (p: string) => existsSync(fx(p))
const read = (p: string) => new Uint8Array(readFileSync(fx(p)))

function src(name: string, bytes: Uint8Array, chunk = 64 * 1024): InputSource {
  return {
    name,
    size: bytes.length,
    stream: () => {
      let o = 0
      return new ReadableStream<Uint8Array>({
        pull(ctl) {
          if (o >= bytes.length) return ctl.close()
          ctl.enqueue(bytes.slice(o, o + chunk))
          o += chunk
        },
      })
    },
  }
}
const load = (p: string, name = p) => src(name, read(p))

const expected = have('expected.json')
  ? JSON.parse(readFileSync(fx('expected.json'), 'utf8'))
  : null
// expected.json may be flat or keyed by fixture; accept both.
const exp = (key: string) =>
  expected && expected[key] && typeof expected[key] === 'object' ? expected[key] : expected

function checkCounts(r: Awaited<ReturnType<typeof parseInputs>>, e: Record<string, number>) {
  expect(r.counts.total).toBe(e.total)
  expect(r.counts.kept).toBe(e.kept)
  expect(r.counts.ads).toBe(e.ads)
  expect(r.counts.music).toBe(e.music)
  expect(r.counts.unknownChannel).toBe(e.unknownChannel)
  expect(r.subscriptions.length).toBe(e.subscriptions)
}

// ── tiny tar writer (ustar + PAX path records, like GNU tar --format=pax) ──

const enc = new TextEncoder()

function tarHeader(name: string, size: number, type = '0'): Uint8Array {
  const h = new Uint8Array(512)
  const put = (s: string, off: number) => h.set(enc.encode(s), off)
  put(name, 0)
  put('0000644\0', 100)
  put(size.toString(8).padStart(11, '0') + '\0', 124)
  put('00000000000\0', 136)
  put(type, 156)
  put('ustar\0', 257)
  put('00', 263)
  h.fill(0x20, 148, 156)
  let sum = 0
  for (const b of h) sum += b
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148)
  return h
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`
  const bl = enc.encode(body).length
  let n = bl + 1
  while (String(n).length + bl !== n) n++
  return `${n}${body}`
}

function makeTar(files: Record<string, Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = []
  const pad = (n: number) => new Uint8Array((512 - (n % 512)) % 512)
  for (const [path, data] of Object.entries(files)) {
    if (/[^\x20-\x7e]/.test(path) || path.length > 99) {
      const recs = enc.encode(paxRecord('path', path))
      parts.push(tarHeader('PaxHeaders/entry', recs.length, 'x'), recs, pad(recs.length))
    }
    parts.push(tarHeader(path.replace(/[^\x20-\x7e]/g, '_').slice(0, 99), data.length))
    parts.push(data, pad(data.length))
  }
  parts.push(new Uint8Array(1024))
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

const KO = 'Takeout/YouTube 및 YouTube Music'

const HISTORY = JSON.stringify([
  {
    header: 'YouTube',
    title: 'Watched A',
    titleUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
    subtitles: [{ name: 'Ch', url: 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa' }],
    time: '2025-01-02T03:04:05.000Z',
  },
])
const SUBS =
  'Channel Id,Channel Url,Channel Title\nUCaaaaaaaaaaaaaaaaaaaaaa,http://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa,Ch\n'

const haveKo = have('ko/watch-history.json') && have('ko/subscriptions.csv') && !!expected
const haveKoHtml = have('ko/watch-history.html') && have('ko/subscriptions.csv') && !!expected

describe('fixtures', () => {
  for (const name of ['takeout-ko.zip', 'takeout-en.zip']) {
    it.skipIf(!have(name) || !expected)(`parses ${name}`, async () => {
      const r = await parseInputs([load(name)], {})
      checkCounts(r, exp(name.replace('.zip', '')))
      expect(r.historyFormat).toBe('json')
      expect(r.sources.history).toMatch(/\.json$/)
      expect(r.sources.subscriptions).toMatch(/\.csv$/)
    })
  }

  it.skipIf(!have('takeout-ko-html.zip') || !expected)('parses takeout-ko-html.zip', async () => {
    const r = await parseInputs([load('takeout-ko-html.zip')], { fallbackTzOffsetMinutes: 540 })
    expect(r.historyFormat).toBe('html')
    checkCounts(r, exp('takeout-ko-html'))
    expect(r.sources.history).toMatch(/시청 기록\.html$/)
  })

  it.skipIf(!have('en/watch-history.json') || !expected)('parses loose en files', async () => {
    const r = await parseInputs([load('en/subscriptions.csv'), load('en/watch-history.json')], {})
    checkCounts(r, exp('en'))
  })

  it.skipIf(!have('takeout-ko.zip'))('includeMusic keeps music entries', async () => {
    const a = await parseInputs([load('takeout-ko.zip')], {})
    const b = await parseInputs([load('takeout-ko.zip')], { includeMusic: true })
    expect(b.counts.music).toBe(0)
    expect(b.counts.kept).toBe(a.counts.kept + a.counts.music)
  })

  it.skipIf(!haveKo)('parses a .tgz with Korean (PAX) paths and a big skipped video', async () => {
    const tar = makeTar({
      'Takeout/archive_browser.html': strToU8('<html></html>'),
      [`${KO}/시청 기록/시청 기록.json`]: read('ko/watch-history.json'),
      [`${KO}/구독정보/구독정보.csv`]: read('ko/subscriptions.csv'),
      [`${KO}/채널/채널.csv`]: strToU8('채널 ID,채널 제목\nUCbbbbbbbbbbbbbbbbbbbbbb,나\n'),
      [`${KO}/동영상/여행.mp4`]: new Uint8Array(8 * 1024 * 1024),
    })
    const tgz = gzipSync(tar, { level: 1 })
    const progress: Progress[] = []
    const r = await parseInputs([src('takeout-20261201T000000Z-001.tgz', tgz)], {}, (p) =>
      progress.push(p),
    )
    checkCounts(r, exp('ko'))
    expect(r.sources.history).toBe(`${KO}/시청 기록/시청 기록.json`)
    expect(r.sources.subscriptions).toBe(`${KO}/구독정보/구독정보.csv`)
    const pct = progress.filter((p) => p.stage === 'read').map((p) => p.percent!)
    expect(pct.at(-1)).toBe(100)
    for (let i = 1; i < pct.length; i++) expect(pct[i]).toBeGreaterThanOrEqual(pct[i - 1])
  })

  it.skipIf(!haveKo)(
    'parses split .tgz parts (history and subscriptions in different parts)',
    async () => {
      const p1 = gzipSync(
        makeTar({
          [`${KO}/시청 기록/시청 기록.json`]: read('ko/watch-history.json'),
          [`${KO}/동영상/a.mp4`]: new Uint8Array(1024 * 1024),
        }),
      )
      const p2 = gzipSync(
        makeTar({ [`${KO}/구독정보/구독정보.csv`]: read('ko/subscriptions.csv') }),
      )
      const r = await parseInputs(
        [src('takeout-002.tgz', p2), src('takeout-001.tgz', p1, 1000)],
        {},
      )
      checkCounts(r, exp('ko'))
    },
  )

  it.skipIf(!haveKo)('parses a plain .tar and NFD (macOS) names', async () => {
    const tar = makeTar({
      [`${KO}/시청 기록/시청 기록.json`.normalize('NFD')]: read('ko/watch-history.json'),
      [`${KO}/구독정보/구독정보.csv`.normalize('NFD')]: read('ko/subscriptions.csv'),
    })
    const r = await parseInputs([src('takeout.tar', tar)], {})
    checkCounts(r, exp('ko'))
    expect(r.sources.history).toBe(`${KO}/시청 기록/시청 기록.json`)
  })

  it.skipIf(!haveKoHtml)('parses HTML history from a .tgz', async () => {
    const tgz = gzipSync(
      makeTar({
        [`${KO}/시청 기록/시청 기록.html`]: read('ko/watch-history.html'),
        [`${KO}/구독정보/구독정보.csv`]: read('ko/subscriptions.csv'),
      }),
    )
    const r = await parseInputs([src('t.tgz', tgz)], { fallbackTzOffsetMinutes: 540 })
    expect(r.historyFormat).toBe('html')
    expect(r.subscriptions.length).toBe(exp('ko').subscriptions)
    expect(r.counts.kept).toBe(exp('ko').kept)
  })

  it.skipIf(!haveKoHtml)('prefers JSON when both JSON and HTML history exist', async () => {
    const r = await parseInputs(
      [
        load('ko/watch-history.html', '시청 기록.html'),
        load('ko/watch-history.json', '시청 기록.json'),
        load('ko/subscriptions.csv', '구독정보.csv'),
      ],
      {},
    )
    expect(r.historyFormat).toBe('json')
    checkCounts(r, exp('ko'))
    expect(r.sources.history).toBe('시청 기록.json')
    expect(r.notes.map((n) => KO_I18N.text(n)).join(' ')).toMatch(/JSON만/)
  })

  it.skipIf(!haveKoHtml)('accepts loose HTML history', async () => {
    const r = await parseInputs(
      [load('ko/watch-history.html', '시청 기록.html'), load('ko/subscriptions.csv')],
      { fallbackTzOffsetMinutes: 540 },
    )
    expect(r.historyFormat).toBe('html')
    expect(r.counts.kept).toBe(exp('ko').kept)
  })
})

describe('shouldKeep', () => {
  it('keeps named and small unknown text files only', () => {
    expect(shouldKeep(`${KO}/시청 기록/시청 기록.html`, 164e6)).toBe(true)
    expect(shouldKeep(`${KO}/구독정보/구독정보.csv`, 46e3)).toBe(true)
    expect(shouldKeep(`${KO}/채널/채널.csv`, 1e3)).toBe(true)
    expect(shouldKeep(`${KO}/채널/huge.csv`, 60e6)).toBe(false)
    expect(shouldKeep(`${KO}/동영상/a.mp4`, 1.7e9)).toBe(false)
    expect(shouldKeep(`${KO}/동영상/a.mp4`, undefined)).toBe(false)
    expect(shouldKeep(`${KO}/시청 기록/검색 기록.html`, 1e3)).toBe(false)
    expect(shouldKeep('history/search-history.json', 1e3)).toBe(false)
  })
})

describe('synthetic inputs', () => {
  it('handles a Takeout split into two zips', async () => {
    const z1 = zipSync({ [`${KO}/시청 기록/시청 기록.json`]: strToU8(HISTORY) })
    const z2 = zipSync({
      [`${KO}/구독 정보/구독 정보.csv`]: strToU8(SUBS),
      [`${KO}/video.mp4`]: new Uint8Array(10),
    })
    const r = await parseInputs([src('takeout-002.zip', z2), src('takeout-001.zip', z1)], {})
    expect(r.counts.kept).toBe(1)
    expect(r.subscriptions).toHaveLength(1)
  })

  it('mixes a zip, a tgz and loose files', async () => {
    const z = zipSync({ 'Takeout/YouTube/history/watch-history.json': strToU8(HISTORY) })
    const t = gzipSync(makeTar({ 'Takeout/YouTube/history/watch-history.json': strToU8(HISTORY) }))
    const r = await parseInputs(
      [src('a.zip', z), src('b.tgz', t), src('subscriptions.csv', strToU8(SUBS))],
      {},
    )
    expect(r.counts.total).toBe(2)
  })

  it('reads a streamed zip with data descriptors', async () => {
    const chunks: Uint8Array[] = []
    const zip = new Zip((err, d) => {
      if (err) throw err
      chunks.push(d)
    })
    for (const [name, data] of [
      ['Takeout/YouTube/history/watch-history.json', strToU8(HISTORY)],
      ['Takeout/YouTube/subscriptions/subscriptions.csv', strToU8(SUBS)],
    ] as const) {
      const f = new ZipDeflate(name)
      zip.add(f)
      f.push(data, true)
    }
    zip.end()
    const z = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0))
    chunks.reduce((o, c) => (z.set(c, o), o + c.length), 0)
    const r = await parseInputs([src('t.zip', z)], {})
    expect(r.counts.kept).toBe(1)
  })

  it('detects archives by magic bytes, not extension', async () => {
    const z = zipSync({
      'a/watch-history.json': strToU8(HISTORY),
      'a/subscriptions.csv': strToU8(SUBS),
    })
    const r = await parseInputs([src('takeout.bin', z)], {})
    expect(r.counts.total).toBe(1)
    const t = gzipSync(makeTar({ 'a/watch-history.json': strToU8(HISTORY) }))
    const r2 = await parseInputs([src('x.dat', t), src('s.csv', strToU8(SUBS))], {})
    expect(r2.counts.total).toBe(1)
  })

  it('falls back when gzip has several members', async () => {
    const tar = makeTar({
      'a/watch-history.json': strToU8(HISTORY),
      'a/subscriptions.csv': strToU8(SUBS),
    })
    const multi = new Uint8Array([
      ...gzipSync(tar.subarray(0, 1024)),
      ...gzipSync(tar.subarray(1024)),
    ])
    const r = await parseInputs([src('t.tgz', multi)], {})
    expect(r.counts.total).toBe(1)
    expect(r.subscriptions).toHaveLength(1)
  })

  it('sniffs content when names are unknown, and ignores search history', async () => {
    const search = JSON.stringify([
      {
        header: 'YouTube',
        title: 'Searched for x',
        titleUrl: 'https://www.youtube.com/results?search_query=x',
        time: '2025-01-01T00:00:00Z',
      },
    ])
    const r = await parseInputs(
      [
        src('x.json', strToU8(HISTORY)),
        src('search-history.json', strToU8(search)),
        src('y.csv', strToU8(SUBS)),
      ],
      {},
    )
    expect(r.counts.total).toBe(1)
  })

  it('prefers a named subscriptions file over a sniffed one', async () => {
    const other =
      'Channel Id,Channel Url\nUCbbbbbbbbbbbbbbbbbbbbbb,http://www.youtube.com/channel/UCbbbbbbbbbbbbbbbbbbbbbb\n'
    const r = await parseInputs(
      [
        src('channel.csv', strToU8(other)),
        src('watch-history.json', strToU8(HISTORY)),
        src('구독정보.csv', strToU8(SUBS)),
      ],
      {},
    )
    expect(r.sources.subscriptions).toBe('구독정보.csv')
  })

  it('concatenates multiple history files', async () => {
    const r = await parseInputs(
      [
        src('watch-history.json', strToU8(HISTORY)),
        src('sub/watch-history.json', strToU8(HISTORY)),
        src('subscriptions.csv', strToU8(SUBS)),
      ],
      {},
    )
    expect(r.counts.total).toBe(2)
  })
})

describe('errors', () => {
  it('throws when no history is present', async () => {
    await expect(parseInputs([src('subscriptions.csv', strToU8(SUBS))], {})).rejects.toThrow(
      '시청 기록 파일',
    )
  })

  it('throws when subscriptions are missing', async () => {
    await expect(parseInputs([src('watch-history.json', strToU8(HISTORY))], {})).rejects.toThrow(
      '구독',
    )
  })

  it('throws a Korean error for a truncated archive', async () => {
    const t = gzipSync(makeTar({ 'a/watch-history.json': strToU8(HISTORY.repeat(50)) }))
    await expect(
      parseInputs([src('t.tgz', t.subarray(0, t.length >> 1)), src('s.csv', strToU8(SUBS))], {}),
    ).rejects.toThrow('t.tgz: 압축 파일이 손상')
  })
})

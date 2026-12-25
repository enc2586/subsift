import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  channelIdFromUrl,
  decodeEntities,
  HTML_SNIFF_CHARS,
  kindFromName,
  looksLikeSubscriptions,
  looksLikeWatchHistory,
  looksLikeWatchHistoryHtml,
  parseCsv,
  parseHistoryHtml,
  parseSubscriptions,
  parseTakeoutDate,
  parseWatchHistory,
  stripTitle,
  videoIdFromUrl,
} from '../src/lib/takeout'
import type { WatchEvent } from '../src/lib/types'

const fixture = (rel: string) => new URL(`./fixtures/${rel}`, import.meta.url)
const text = (rel: string) => readFileSync(fixture(rel), 'utf8')
const json = (rel: string): unknown => JSON.parse(text(rel))

interface Expected {
  total: number
  kept: number
  ads: number
  music: number
  nonWatch: number
  unknownChannel: number
  subscriptions: number
  shorts: number
  keptChannelIds: string[]
  subscriptionIds: string[]
  latestTime: string
  earliestTime: string
}
const expected = json('expected.json') as Expected

const en = parseWatchHistory(json('en/watch-history.json'))
const ko = parseWatchHistory(json('ko/watch-history.json'))
const htmlEn = parseWatchHistory(parseHistoryHtml(text('en/watch-history.html')))
const htmlKo = parseWatchHistory(parseHistoryHtml(text('ko/watch-history.html')))
const expectedCounts = {
  total: expected.total,
  kept: expected.kept,
  ads: expected.ads,
  music: expected.music,
  nonWatch: expected.nonWatch,
  unknownChannel: expected.unknownChannel,
  badDate: 0, // every fake date is in a form the parser reads
}

describe('parseWatchHistory', () => {
  it.each([
    ['json en', en],
    ['json ko', ko],
    ['html en', htmlEn],
    ['html ko', htmlKo],
  ])('%s counts match expected.json', (_name, r) => {
    expect(r.counts).toEqual(expectedCounts)
    const c = r.counts
    expect(c.kept + c.ads + c.music + c.nonWatch + c.unknownChannel).toBe(c.total)
    expect(r.events).toHaveLength(expected.kept)
    expect(r.events.filter((e) => e.isShorts)).toHaveLength(expected.shorts)
    expect([...new Set(r.events.map((e) => e.channelId))].sort()).toEqual(expected.keptChannelIds)
    // Every kept watch carries the channel name (used by 내 시청 통계).
    expect(r.events.every((e) => typeof e.channelTitle === 'string' && e.channelTitle)).toBe(true)
  })

  it('keeps newest-first order and the expected time range', () => {
    const times = en.events.map((e) => e.watchedAt)
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(times[0]).toBe(Date.parse(expected.latestTime))
    expect(times.at(-1)).toBe(Date.parse(expected.earliestTime))
  })

  it('en and ko give identical events apart from the title wrapper', () => {
    const key = (r: typeof en) =>
      r.events.map((e) => [e.channelId, e.videoId, e.watchedAt, e.isShorts])
    expect(key(ko)).toEqual(key(en))
    expect(ko.events.map((e) => e.title)).toEqual(en.events.map((e) => e.title))
    expect(
      en.events.every((e) =>
        /^(?:(?:Fake video|가짜 영상) \d+|Fake video \d+ & "friends" <it's>)$/.test(e.title),
      ),
    ).toBe(true)
    expect(en.events.some((e) => e.title.includes('&'))).toBe(true)
  })

  it('extracts 11-char video ids, including repeats', () => {
    expect(en.events.every((e) => e.videoId !== null && e.videoId.length === 11)).toBe(true)
    const ids = en.events.map((e) => e.videoId)
    expect(new Set(ids).size).toBeLessThan(ids.length)
  })

  it('includeMusic keeps music entries', () => {
    const r = parseWatchHistory(json('en/watch-history.json'), { includeMusic: true })
    expect(r.counts.music).toBe(0)
    expect(r.counts.kept).toBe(expected.kept + expected.music)
    expect(r.counts.ads).toBe(expected.ads)
    expect(r.counts.nonWatch).toBe(expected.nonWatch)
    expect(r.counts.total).toBe(expected.total)
  })

  it('counts non-watch activity separately (JSON)', () => {
    const ch = 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa'
    const t = '2026-01-01T00:00:00Z'
    const r = parseWatchHistory([
      // community post, with a channel
      {
        header: 'YouTube',
        title: 'Viewed Fake post',
        titleUrl: 'https://www.youtube.com/post/UgkxAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        subtitles: [{ name: 'c', url: ch }],
        time: t,
      },
      { header: 'YouTube', title: 'Viewed a post that is no longer available', time: t },
      { header: 'YouTube', title: '더 이상 사용할 수 없는 게시물을 조회함', time: t },
      {
        header: 'YouTube',
        title: 'Searched for fake',
        titleUrl: 'https://www.youtube.com/results?search_query=fake',
        time: t,
      },
      // removed videos stay unknownChannel
      { header: 'YouTube', title: 'Watched a video that has been removed', time: t },
      {
        header: 'YouTube',
        title: 'Watched https://www.youtube.com/watch?v=abcdefghijk',
        titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
        time: t,
      },
      { header: 'YouTube', title: '삭제된 동영상을 시청했습니다.', time: t },
      // a normal watch
      {
        header: 'YouTube',
        title: 'Watched x',
        titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
        subtitles: [{ name: 'c', url: ch }],
        time: t,
      },
      // an ad pointing at a post still counts as an ad (ads come first)
      {
        header: 'YouTube',
        title: 'Viewed ad',
        titleUrl: 'https://www.youtube.com/post/x',
        details: [{ name: 'From Google Ads' }],
        time: t,
      },
    ])
    expect(r.counts).toEqual({
      total: 9,
      kept: 1,
      ads: 1,
      music: 0,
      nonWatch: 4,
      unknownChannel: 3,
      badDate: 0,
    })
  })

  it('counts watches with an unreadable time as badDate inside unknownChannel', () => {
    const ch = 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa'
    const watch = (time?: string) => ({
      header: 'YouTube',
      title: 'Watched x',
      titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      subtitles: [{ name: 'c', url: ch }],
      ...(time === undefined ? {} : { time }),
    })
    const r = parseWatchHistory([
      watch('2026-01-02T00:00:00.000Z'),
      watch(),
      watch('not a date'),
      { header: 'YouTube', title: 'Watched a video that has been removed' },
    ])
    expect(r.counts).toMatchObject({ total: 4, kept: 1, unknownChannel: 3, badDate: 3 })
  })

  it('rejects non-arrays', () => {
    expect(() => parseWatchHistory({})).toThrow()
  })
})

describe('parseSubscriptions', () => {
  const subsEn = parseSubscriptions(text('en/subscriptions.csv'))
  const subsKo = parseSubscriptions(text('ko/subscriptions.csv'))

  it('en and ko parse to the same 40 entries, in file order', () => {
    expect(subsEn).toHaveLength(expected.subscriptions)
    expect(subsKo).toEqual(subsEn)
    expect(subsEn.map((s) => s.channelId)).toEqual(expected.subscriptionIds)
    expect(subsEn.every((s) => s.url === `http://www.youtube.com/channel/${s.channelId}`)).toBe(
      true,
    )
  })

  it('keeps titles with commas and quotes intact', () => {
    const titles = subsEn.map((s) => s.title)
    expect(titles).toContain('Fake Channel, Vol. 6')
    expect(titles).toContain('Fake "Quoted" Channel 12')
    expect(titles).toContain('가짜 채널, 시즌 2')
  })

  it('the ko file starts with a BOM and CRLF endings', () => {
    expect(text('ko/subscriptions.csv').charCodeAt(0)).toBe(0xfeff)
    expect(text('en/subscriptions.csv')).toContain('\r\n')
    expect(text('en/subscriptions.csv').endsWith('\r\n\r\n')).toBe(true)
  })

  it('subscribed ids line up with the history', () => {
    const subIds = new Set(subsEn.map((s) => s.channelId))
    const watched = new Set(en.events.map((e) => e.channelId))
    expect([...subIds].filter((id) => !watched.has(id)).length).toBeGreaterThan(0)
    expect([...watched].filter((id) => !subIds.has(id)).length).toBeGreaterThan(0)
  })
})

describe('parseCsv', () => {
  it('handles a quoted newline inside a field', () => {
    expect(parseCsv('a,"line1\nline2",c\r\nd,e,f')).toEqual([
      ['a', 'line1\nline2', 'c'],
      ['d', 'e', 'f'],
    ])
  })

  it('handles escaped quotes', () => {
    expect(parseCsv('"say ""hi""",x')).toEqual([['say "hi"', 'x']])
  })

  it('handles CR-only line endings', () => {
    expect(parseCsv('a,b\rc,d\re,f')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f'],
    ])
  })

  it('handles a missing trailing newline and a trailing one', () => {
    expect(parseCsv('a,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect(parseCsv('a,b\nc,d\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
  })

  it('strips a BOM and keeps empty fields', () => {
    expect(parseCsv('﻿a,,c')).toEqual([['a', '', 'c']])
  })
})

describe('stripTitle', () => {
  it('strips the English prefix', () => {
    expect(stripTitle('Watched Fake video 1')).toBe('Fake video 1')
  })
  it('strips the Korean suffix', () => {
    expect(stripTitle('가짜 영상 1 을(를) 시청했습니다.')).toBe('가짜 영상 1')
  })
  it('strips the Korean suffix without a space before 을(를)', () => {
    expect(stripTitle('가짜 영상 1을(를) 시청했습니다.')).toBe('가짜 영상 1')
  })
  it('leaves other text untouched', () => {
    expect(stripTitle('Searched for fake query')).toBe('Searched for fake query')
    expect(stripTitle('삭제된 동영상을 시청했습니다.')).toBe('삭제된 동영상을 시청했습니다.')
    expect(stripTitle(undefined)).toBe('')
  })
})

describe('url helpers', () => {
  it('extracts channel and video ids', () => {
    expect(channelIdFromUrl('http://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa')).toBe(
      'UCaaaaaaaaaaaaaaaaaaaaaa',
    )
    expect(channelIdFromUrl('https://www.youtube.com/@fakehandle')).toBeNull()
    expect(videoIdFromUrl('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk')
    expect(videoIdFromUrl('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk')
    expect(videoIdFromUrl('https://music.youtube.com/watch?v=abc-_fghijk&x=1')).toBe('abc-_fghijk')
    expect(videoIdFromUrl('https://www.youtube.com/results?search_query=x')).toBeNull()
  })
})

describe('file detection on the fixture zips', () => {
  const cases = [
    {
      zip: 'takeout-ko.zip',
      dir: 'Takeout/YouTube 및 YouTube Music/',
      history: '시청 기록/시청 기록.json',
      search: '시청 기록/검색 기록.json',
      subs: '구독정보/구독정보.csv',
      channel: '채널/채널.csv',
    },
    {
      zip: 'takeout-en.zip',
      dir: 'Takeout/YouTube and YouTube Music/',
      history: 'history/watch-history.json',
      search: 'history/search-history.json',
      subs: 'subscriptions/subscriptions.csv',
      channel: 'channels/channel.csv',
    },
  ]

  describe.each(cases)('$zip', (c) => {
    const files = unzipSync(new Uint8Array(readFileSync(fixture(c.zip))))
    const read = (rel: string) => strFromU8(files[c.dir + rel])

    it('contains exactly the expected entries', () => {
      expect(Object.keys(files).sort()).toEqual(
        [
          ...[c.history, c.search, c.subs, c.channel].map((r) => c.dir + r),
          'Takeout/archive_browser.html',
        ].sort(),
      )
    })

    it('classifies by name', () => {
      expect(kindFromName(c.dir + c.history)).toBe('history')
      expect(kindFromName(c.dir + c.subs)).toBe('subscriptions')
      expect(kindFromName(c.dir + c.search)).toBe('other')
      expect(kindFromName(c.dir + c.channel)).toBeNull()
      expect(kindFromName('Takeout/archive_browser.html')).toBeNull()
    })

    it('classifies by content', () => {
      expect(looksLikeWatchHistory(JSON.parse(read(c.history)))).toBe(true)
      expect(looksLikeWatchHistory(JSON.parse(read(c.search)))).toBe(false)
      expect(looksLikeSubscriptions(read(c.subs))).toBe(true)
      expect(looksLikeSubscriptions(read(c.channel))).toBe(false)
    })

    it('the zipped history and subscriptions parse like the loose files', () => {
      const r = parseWatchHistory(JSON.parse(read(c.history)))
      expect(r.counts.kept).toBe(expected.kept)
      expect(parseSubscriptions(read(c.subs))).toHaveLength(expected.subscriptions)
    })
  })
})

// ── HTML history ────────────────────────────────────────────────────────────

describe('parseHistoryHtml', () => {
  // HTML dates have whole seconds; JSON keeps milliseconds.
  const key = (events: WatchEvent[], toSeconds: boolean) =>
    events.map((e) => [
      e.channelId,
      e.videoId,
      toSeconds ? Math.floor(e.watchedAt / 1000) * 1000 : e.watchedAt,
      e.isShorts,
      e.title,
    ])

  it('HTML en, HTML ko, JSON en and JSON ko give the same events', () => {
    const base = key(en.events, true)
    expect(key(ko.events, true)).toEqual(base)
    expect(key(htmlEn.events, false)).toEqual(base)
    expect(key(htmlKo.events, false)).toEqual(base)
    expect(htmlKo.events.filter((e) => e.isShorts)).toHaveLength(expected.shorts)
    expect([...new Set(htmlKo.events.map((e) => e.channelId))].sort()).toEqual(
      expected.keptChannelIds,
    )
  })

  it('emits JSON-shaped entries with the locale wrapper kept in the title', () => {
    const entries = parseHistoryHtml(text('ko/watch-history.html'))
    expect(entries).toHaveLength(expected.total)
    const raw = json('ko/watch-history.json') as Record<string, unknown>[]
    expect(entries[0]).toEqual({
      header: raw[0].header,
      title: raw[0].title,
      titleUrl: raw[0].titleUrl,
      subtitles: raw[0].subtitles,
      time: new Date(Math.floor(Date.parse(raw[0].time as string) / 1000) * 1000).toISOString(),
    })
    const en0 = parseHistoryHtml(text('en/watch-history.html'))[0]
    expect(en0.title).toMatch(/^Watched /)
  })

  it('decodes entities in titles, channel names and URLs', () => {
    const entries = parseHistoryHtml(text('en/watch-history.html'))
    expect(entries.some((e) => e.title.endsWith(`& "friends" <it's>`))).toBe(true)
    const names = entries.flatMap((e) => e.subtitles?.map((s) => s.name) ?? [])
    expect(names).toContain('Fake "Quoted" Channel 12')
    expect(entries.every((e) => !/&(?:amp|quot|lt|gt|#39);/.test(JSON.stringify(e)))).toBe(true)
  })

  it('reads a real-shaped Korean entry', () => {
    const cell = (body: string, header = 'YouTube', caption = '') =>
      '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">' +
      `<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">${header}<br></p></div>` +
      `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${body}</div>` +
      '<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div>' +
      '<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>제품:</b><br>&emsp;YouTube<br>' +
      `${caption}<b>이 활동이 기록된 이유</b><br>&emsp;설명 <a href="https://myaccount.google.com/activitycontrols">링크</a></div></div></div>`
    const ch = 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa'
    const html =
      '<html><head><style>.outer-cell{}</style></head><body><div class="mdl-grid">' +
      cell(
        `<a href="https://www.youtube.com/watch?v=abcdefghijk">Tom &amp; Jerry&#39;s &quot;Day&quot;</a>\u00a0을(를) 시청했습니다.<br><a href="${ch}">A &amp; B</a><br>2026. 12. 11. 오후 11:43:26 KST<br>`,
      ) +
      cell(
        '<a href="https://www.youtube.com/watch?v=bbbbbbbbbbb">https://www.youtube.com/watch?v=bbbbbbbbbbb</a>\u00a0을(를) 시청했습니다.<br>2026. 1. 2. 오전 12:05:00 KST<br>',
      ) +
      cell(
        `<a href="https://www.youtube.com/post/UgkxAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA">글</a>\u00a0목록을 확인함<br><a href="${ch}">A</a><br>2026. 1. 2. 오전 9:00:00 KST<br>`,
      ) +
      cell('더 이상 사용할 수 없는 게시물을 조회함<br>2026. 1. 2. 오전 9:00:00 KST<br>') +
      cell(
        `<a href="https://music.youtube.com/watch?v=ccccccccccc">Song</a>\u00a0을(를) 시청했습니다.<br><a href="${ch}">A</a><br>2026. 1. 2. 오후 12:00:00 KST<br>`,
        'YouTube Music',
      ) +
      cell(
        `<a href="https://www.youtube.com/watch?v=ddddddddddd">Ad</a>\u00a0을(를) 시청했습니다.<br>2026. 1. 2. 오후 1:00:00 KST<br>`,
        'YouTube',
        '<b>세부정보:</b><br>&emsp;Google 광고에서<br>',
      ) +
      '</div></body></html>'
    const entries = parseHistoryHtml(html)
    expect(entries[0]).toEqual({
      header: 'YouTube',
      title: `Tom & Jerry's "Day" 을(를) 시청했습니다.`,
      titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      subtitles: [{ name: 'A & B', url: ch }],
      time: '2026-12-11T14:43:26.000Z',
    })
    expect(entries[1].subtitles).toBeUndefined()
    expect(entries[1].time).toBe('2026-01-01T15:05:00.000Z')
    expect(entries[3]).toEqual({
      header: 'YouTube',
      title: '더 이상 사용할 수 없는 게시물을 조회함',
      time: '2026-01-02T00:00:00.000Z',
    })
    expect(entries[4].header).toBe('YouTube Music')
    expect(entries[5].details).toEqual([{ name: 'Google 광고에서' }])
    const r = parseWatchHistory(entries)
    expect(r.counts).toEqual({
      total: 6,
      kept: 1,
      ads: 1,
      music: 1,
      nonWatch: 2,
      unknownChannel: 1,
      badDate: 0,
    })
    expect(r.events[0].title).toBe(`Tom & Jerry's "Day"`)
  })

  it('an unparseable date leaves time out, so the entry is unknownChannel', () => {
    const html =
      '<div class="outer-cell"><div class="mdl-typography--title">YouTube<br></div>' +
      '<div class="content-cell mdl-typography--body-1">Watched <a href="https://www.youtube.com/watch?v=abcdefghijk">x</a><br>' +
      '<a href="https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa">c</a><br>sometime<br></div></div>'
    const entries = parseHistoryHtml(html)
    expect(entries[0].time).toBeUndefined()
    expect(entries[0].subtitles?.[0].name).toBe('c')
    expect(parseWatchHistory(entries).counts.unknownChannel).toBe(1)
  })

  it('returns nothing for HTML without entries', () => {
    expect(parseHistoryHtml('<html><body>Fake archive browser</body></html>')).toEqual([])
  })

  it('parses 150k entries quickly', () => {
    const css = '<style>' + '.outer-cell{padding:8px}'.repeat(6000) + '</style>'
    const parts: string[] = [`<html><head>${css}</head><body><div class="mdl-grid">`]
    const why = '&emsp;' + '가짜 설명 문구입니다. '.repeat(30)
    for (let i = 0; i < 150_000; i++) {
      const v = String(i).padStart(11, 'v')
      const c = 'UC' + String(i % 2000).padStart(22, 'c')
      const s = String(i % 60).padStart(2, '0')
      parts.push(
        '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid"><div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">YouTube<br></p></div>' +
          `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1"><a href="https://www.youtube.com/watch?v=${v}">Video &amp; ${i}</a>\u00a0을(를) 시청했습니다.<br>` +
          `<a href="https://www.youtube.com/channel/${c}">Chan ${i % 2000}</a><br>2026. 12. 11. 오후 11:43:${s} KST<br></div>` +
          '<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div>' +
          `<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>제품:</b><br>&emsp;YouTube<br><b>이 활동이 기록된 이유</b><br>${why}<a href="https://myaccount.google.com/activitycontrols">설정</a></div></div></div>`,
      )
    }
    parts.push('</div></body></html>')
    const html = parts.join('')
    parts.length = 0
    const t0 = performance.now()
    const r = parseWatchHistory(parseHistoryHtml(html))
    const ms = performance.now() - t0
    console.log(
      `parseHistoryHtml: ${(html.length / 1e6).toFixed(0)}M chars, 150k entries, ${Math.round(ms)} ms`,
    )
    expect(r.counts.kept).toBe(150_000)
    expect(r.events[7].title).toBe('Video & 7')
    // Only catches quadratic blow-ups: a loaded CI runner already needs well over half of 3 s.
    expect(ms).toBeLessThan(10_000)
  }, 30_000)
})

describe('parseTakeoutDate', () => {
  const iso = (s: string, fb?: number) => {
    const t = parseTakeoutDate(s, fb)
    return t === null ? null : new Date(t).toISOString()
  }

  it.each([
    ['2026. 12. 11. 오후 11:43:26 KST', '2026-12-11T14:43:26.000Z'],
    ['2026. 1. 2. 오전 12:05:09 KST', '2026-01-01T15:05:09.000Z'], // 오전 12시 = 00시
    ['2026. 1. 2. 오후 12:05:09 KST', '2026-01-02T03:05:09.000Z'], // 오후 12시 = 12시
    ['2026. 3. 9. 오전 1:00:00 KST', '2026-03-08T16:00:00.000Z'],
    ['2026. 3. 9. 오전 1:00:00 UTC', '2026-03-09T01:00:00.000Z'],
    ['2026.12.31. 오후 11:59:59 KST', '2026-12-31T14:59:59.000Z'],
    ['Dec 11, 2026, 11:43:26 PM KST', '2026-12-11T14:43:26.000Z'],
    ['Dec 11, 2026, 11:43:26\u00a0PM KST', '2026-12-11T14:43:26.000Z'],
    ['Dec 11, 2026, 11:43:26\u202fPM KST', '2026-12-11T14:43:26.000Z'],
    ['Jan 2, 2026, 12:05:09 AM KST', '2026-01-01T15:05:09.000Z'],
    ['Jan 2, 2026, 12:05:09 PM KST', '2026-01-02T03:05:09.000Z'],
    ['September 3, 2026, 1:02:03 AM UTC', '2026-09-03T01:02:03.000Z'],
    ['11 Dec 2026, 23:43:26 GMT', '2026-12-11T23:43:26.000Z'],
    ['11 Dec 2026, 23:43:26 PST', '2026-12-12T07:43:26.000Z'], // "P" of PST is not PM
    ['Dec 11, 2026, 11:43:26 PM GMT+09:00', '2026-12-11T14:43:26.000Z'],
    ['Dec 11, 2026, 11:43:26 PM UTC-5', '2026-12-12T04:43:26.000Z'],
  ])('%s', (s, want) => {
    expect(iso(s)).toBe(want)
  })

  it.each([
    ['KST', 540],
    ['JST', 540],
    ['UTC', 0],
    ['GMT', 0],
    ['PST', -480],
    ['PDT', -420],
    ['MST', -420],
    ['MDT', -360],
    ['CST', -360],
    ['CDT', -300],
    ['EST', -300],
    ['EDT', -240],
    ['CET', 60],
    ['CEST', 120],
    ['BST', 60],
    ['IST', 330],
    ['AEST', 600],
    ['AEDT', 660],
    ['SGT', 480],
    ['HKT', 480],
    ['ICT', 420],
    ['WIB', 420],
    ['PHT', 480],
  ])('zone %s is UTC%+d min', (tz, offset) => {
    const local = Date.UTC(2026, 5, 15, 13, 30, 0)
    expect(parseTakeoutDate(`Jun 15, 2026, 1:30:00 PM ${tz}`)).toBe(local - offset * 60_000)
    expect(parseTakeoutDate(`2026. 6. 15. 오후 1:30:00 ${tz}`)).toBe(local - offset * 60_000)
  })

  it('unknown or missing zone uses the fallback offset (default 0)', () => {
    expect(iso('2026. 6. 15. 오후 1:30:00 XYZT')).toBe('2026-06-15T13:30:00.000Z')
    expect(iso('2026. 6. 15. 오후 1:30:00 XYZT', 540)).toBe('2026-06-15T04:30:00.000Z')
    expect(iso('Jun 15, 2026, 1:30:00 PM', -300)).toBe('2026-06-15T18:30:00.000Z')
    const html =
      '<div class="outer-cell"><p class="mdl-typography--title">YouTube<br></p>' +
      '<div class="content-cell mdl-typography--body-1">x<br>2026. 6. 15. 오후 1:30:00 XYZT<br></div></div>'
    expect(parseHistoryHtml(html, { fallbackTzOffsetMinutes: 540 })[0].time).toBe(
      '2026-06-15T04:30:00.000Z',
    )
  })

  it.each([
    'sometime',
    '',
    '2026. 13. 1. 오전 1:00:00 KST',
    '2026. 2. 30. 오전 1:00:00 KST',
    '2026. 2. 3. 오후 13:00:00 KST',
    'Foo 11, 2026, 11:43:26 PM KST',
    'Dec 11, 2026, 11:61:26 PM KST',
  ])('rejects %j', (s) => {
    expect(parseTakeoutDate(s)).toBeNull()
  })
})

describe('decodeEntities', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &apos;f&apos;')).toBe(
      `a & b <c> "d" 'e' 'f'`,
    )
    expect(decodeEntities('&#xAC00;&#44032;&emsp;&nbsp;')).toBe('가가\u2003\u00a0')
    expect(decodeEntities('&amp;amp;')).toBe('&amp;')
  })
  it('leaves unknown entities and bare ampersands alone', () => {
    expect(decodeEntities('&bogus; &constructor; R&D &#0;')).toBe('&bogus; &constructor; R&D &#0;')
  })
})

describe('HTML file detection', () => {
  const css =
    '<style>' +
    '.outer-cell{padding:8px} a[href*="youtube.com/watch?v="]{}'.repeat(2500) +
    '</style>'

  it('kindFromName handles HTML history names (NFC and NFD)', () => {
    expect(kindFromName('Takeout/YouTube and YouTube Music/history/watch-history.html')).toBe(
      'history',
    )
    expect(kindFromName('Takeout/YouTube 및 YouTube Music/시청 기록/시청 기록.html')).toBe(
      'history',
    )
    expect(kindFromName('시청 기록.html'.normalize('NFD'))).toBe('history')
    expect(kindFromName('x/search-history.html')).toBe('other')
    expect(kindFromName('x/검색 기록.html'.normalize('NFD'))).toBe('other')
    expect(kindFromName('Takeout/archive_browser.html')).toBeNull()
  })

  it('looksLikeWatchHistoryHtml accepts watch history after a large style block', () => {
    expect(css.length).toBeGreaterThan(140_000)
    for (const loc of ['ko', 'en']) {
      const body = text(`${loc}/watch-history.html`)
      const i = body.indexOf('<body>')
      const head = (body.slice(0, i) + css + body.slice(i)).slice(0, HTML_SNIFF_CHARS)
      expect(looksLikeWatchHistoryHtml(head)).toBe(true)
    }
  })

  it('looksLikeWatchHistoryHtml rejects search history and other pages', () => {
    const files = unzipSync(new Uint8Array(readFileSync(fixture('takeout-ko-html.zip'))))
    const dir = 'Takeout/YouTube 및 YouTube Music/'
    expect(looksLikeWatchHistoryHtml(strFromU8(files[dir + '시청 기록/검색 기록.html']))).toBe(
      false,
    )
    expect(looksLikeWatchHistoryHtml(strFromU8(files['Takeout/archive_browser.html']))).toBe(false)
    expect(looksLikeWatchHistoryHtml(css)).toBe(false)
    expect(looksLikeWatchHistoryHtml(strFromU8(files[dir + '시청 기록/시청 기록.html']))).toBe(true)
  })

  it('takeout-ko-html.zip holds HTML history that parses like the JSON', () => {
    const files = unzipSync(new Uint8Array(readFileSync(fixture('takeout-ko-html.zip'))))
    const dir = 'Takeout/YouTube 및 YouTube Music/'
    expect(Object.keys(files).sort()).toEqual(
      [
        `${dir}시청 기록/시청 기록.html`,
        `${dir}시청 기록/검색 기록.html`,
        `${dir}구독정보/구독정보.csv`,
        `${dir}채널/채널.csv`,
        'Takeout/archive_browser.html',
      ].sort(),
    )
    expect(kindFromName(`${dir}시청 기록/시청 기록.html`)).toBe('history')
    expect(kindFromName(`${dir}시청 기록/검색 기록.html`)).toBe('other')
    const r = parseWatchHistory(
      parseHistoryHtml(strFromU8(files[`${dir}시청 기록/시청 기록.html`])),
    )
    expect(r.counts).toEqual(expectedCounts)
  })
})

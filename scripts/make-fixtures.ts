// Generates 100% fake Takeout-shaped fixtures into tests/fixtures/ (deterministic).
//   node scripts/make-fixtures.ts          small fixtures (JSON + HTML history) + expected.json
//   node scripts/make-fixtures.ts --big    100k-entry perf sample into tests/fixtures/big/ (git-ignored)
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'

type Locale = 'en' | 'ko'
type Kind =
  'video' | 'short' | 'music' | 'ad' | 'removed' | 'removedBare' | 'noChannel' | 'post' | 'postGone'

interface Chan {
  id: string
  name: string
}

interface Raw {
  kind: Kind
  /** Unix ms (whole seconds when `noMs`). */
  time: number
  videoId: string
  title: string
  channel: Chan | null
  /** Whether the rendered entry carries `subtitles`. */
  withSubs: boolean
  /** Community post id (`post` kind). */
  postId?: string
}

const DAY = 86_400_000
const NOW = Date.UTC(2026, 10, 30, 12, 34, 56, 789)
const SPAN_START = NOW - 3 * 365 * DAY
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeRng(seed: number) {
  const next = mulberry32(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
  const pick = <T>(arr: readonly T[]): T => arr[int(0, arr.length - 1)]
  const shuffle = <T>(arr: T[]): T[] => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = int(0, i)
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr
  }
  const used = new Set<string>()
  const id = (len: number, prefix = ''): string => {
    for (;;) {
      let s = prefix
      while (s.length < prefix.length + len) s += ID_CHARS[int(0, ID_CHARS.length - 1)]
      if (!used.has(s) && !s.includes('AIza')) {
        used.add(s)
        return s
      }
    }
  }
  return { next, int, pick, shuffle, id }
}

const pad = (n: number) => String(n).padStart(2, '0')
const channelUrl = (id: string) => `https://www.youtube.com/channel/${id}`

function videoTitle(n: number): string {
  // Every 9th title carries characters that HTML exports escape as entities.
  if (n % 9 === 0) return `Fake video ${n} & "friends" <it's>`
  return n % 2 === 0 ? `Fake video ${n}` : `가짜 영상 ${n}`
}

const REMOVED_EN = 'Watched a video that has been removed'
const REMOVED_KO = '삭제된 동영상을 시청했습니다.'
const POST_GONE_EN = 'Viewed a post that is no longer available'
const POST_GONE_KO = '더 이상 사용할 수 없는 게시물을 조회함'

function wrapTitle(r: Raw, locale: Locale): string {
  if (r.kind === 'removed' || r.kind === 'removedBare')
    return locale === 'en' ? REMOVED_EN : REMOVED_KO
  if (r.kind === 'postGone') return locale === 'en' ? POST_GONE_EN : POST_GONE_KO
  if (r.kind === 'post') return locale === 'en' ? `Viewed ${r.title}` : `${r.title} 목록을 확인함`
  return locale === 'en' ? `Watched ${r.title}` : `${r.title} 을(를) 시청했습니다.`
}

function titleUrlOf(r: Raw): string | null {
  if (r.kind === 'removedBare' || r.kind === 'postGone') return null
  if (r.kind === 'post') return `https://www.youtube.com/post/${r.postId}`
  const host = r.kind === 'music' ? 'music.youtube.com' : 'www.youtube.com'
  const path = r.kind === 'short' ? `/shorts/${r.videoId}` : `/watch?v=${r.videoId}`
  return `https://${host}${path}`
}

function adDetail(locale: Locale): string {
  return locale === 'en' ? 'From Google Ads' : 'Google 광고에서'
}

function render(r: Raw, locale: Locale): Record<string, unknown> {
  const e: Record<string, unknown> = {
    header: r.kind === 'music' ? 'YouTube Music' : 'YouTube',
    title: wrapTitle(r, locale),
  }
  const titleUrl = titleUrlOf(r)
  if (titleUrl) e.titleUrl = titleUrl
  if (r.withSubs && r.channel) {
    e.subtitles = [{ name: r.channel.name, url: channelUrl(r.channel.id) }]
  } else if (r.kind === 'noChannel') {
    e.subtitles = [{ name: 'Fake Handle', url: 'https://www.youtube.com/@fakehandle' }]
  }
  e.time = new Date(r.time).toISOString().replace('.000Z', 'Z')
  e.products = ['YouTube']
  e.activityControls = ['YouTube watch history']
  if (r.kind === 'ad') e.details = [{ name: adDetail(locale) }]
  return e
}

// ── HTML history (Takeout's default "시청 기록.html" / "watch-history.html") ──

const KST_OFFSET_MS = 9 * 3_600_000
const EN_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
// Real English exports put a normal space, NBSP or U+202F before AM/PM.
const AMPM_SPACES = [' ', '\u00a0', '\u202f']

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** KST wall-clock date line. Milliseconds are dropped, as in real HTML exports. */
function htmlDate(time: number, locale: Locale, seq: number): string {
  const d = new Date(time + KST_OFFSET_MS)
  const h = d.getUTCHours()
  const h12 = h % 12 === 0 ? 12 : h % 12
  const hms = `${h12}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  if (locale === 'ko') {
    const half = h < 12 ? '오전' : '오후'
    return `${d.getUTCFullYear()}. ${d.getUTCMonth() + 1}. ${d.getUTCDate()}. ${half} ${hms} KST`
  }
  const sp = AMPM_SPACES[seq % AMPM_SPACES.length]
  return `${EN_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${hms}${sp}${h < 12 ? 'AM' : 'PM'} KST`
}

const a = (href: string, text: string) => `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`

function htmlActivity(r: Raw, locale: Locale): string {
  const url = titleUrlOf(r)
  if (!url) return escapeHtml(wrapTitle(r, locale))
  // Removed videos: the link text is the URL itself and no channel line follows.
  const text = r.kind === 'removed' ? url : r.title
  if (r.kind === 'post') {
    return locale === 'en' ? `Viewed ${a(url, text)}` : `${a(url, text)}\u00a0목록을 확인함`
  }
  return locale === 'en' ? `Watched ${a(url, text)}` : `${a(url, text)}\u00a0을(를) 시청했습니다.`
}

function htmlEntry(r: Raw, locale: Locale, seq: number): string {
  const header = r.kind === 'music' ? 'YouTube Music' : 'YouTube'
  const lines = [htmlActivity(r, locale)]
  if (r.withSubs && r.channel) lines.push(a(channelUrl(r.channel.id), r.channel.name))
  else if (r.kind === 'noChannel')
    lines.push(a('https://www.youtube.com/@fakehandle', 'Fake Handle'))
  lines.push(htmlDate(r.time, locale, seq))
  const L =
    locale === 'en'
      ? { products: 'Products:', details: 'Details:', why: 'Why is this here?' }
      : { products: '제품:', details: '세부정보:', why: '이 활동이 기록된 이유' }
  const why =
    locale === 'en'
      ? 'Fake explanation text. <a href="https://myaccount.google.com/activitycontrols">Fake settings link</a>.'
      : '가짜 설명 문구입니다. <a href="https://myaccount.google.com/activitycontrols">가짜 설정 링크</a>.'
  let caption = `<b>${L.products}</b><br>&emsp;${header}<br>`
  if (r.kind === 'ad') caption += `<b>${L.details}</b><br>&emsp;${escapeHtml(adDetail(locale))}<br>`
  caption += `<b>${L.why}</b><br>&emsp;${why}`
  return (
    '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">' +
    `<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">${header}<br></p></div>` +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${lines.join('<br>')}<br></div>` +
    '<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div>' +
    `<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption">${caption}</div>` +
    '</div></div>'
  )
}

const HTML_STYLE =
  '.mdl-grid{display:flex;flex-flow:row wrap;margin:0 auto;align-items:stretch}' +
  '.mdl-cell{box-sizing:border-box}.outer-cell{padding:8px}.header-cell{padding:0}' +
  '.content-cell{padding:4px}.mdl-typography--title{font-size:20px;font-weight:500}' +
  '.mdl-typography--caption{font-size:12px}.mdl-typography--text-right{text-align:right}'

function htmlPage(body: string): string {
  return (
    '<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8">' +
    `<title>Fake activity</title><style type="text/css">${HTML_STYLE}</style></head>` +
    `<body><div class="mdl-grid">${body}</div></body></html>\n`
  )
}

function historyHtml(raws: Raw[], locale: Locale): string {
  return htmlPage(raws.map((r, i) => htmlEntry(r, locale, i)).join(''))
}

function csvQuote(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

function subscriptionsCsv(subs: Chan[], locale: Locale): string {
  const header =
    locale === 'en' ? 'Channel Id,Channel Url,Channel Title' : '채널 ID,채널 URL,채널 제목'
  const lines = [
    header,
    ...subs.map((c) => `${c.id},http://www.youtube.com/channel/${c.id},${csvQuote(c.name)}`),
  ]
  // CRLF after every row plus one extra blank line, like real exports.
  const text = lines.join('\r\n') + '\r\n\r\n'
  return locale === 'ko' ? '﻿' + text : text
}

function historyJson(raws: Raw[], locale: Locale): string {
  return (
    JSON.stringify(
      raws.map((r) => render(r, locale)),
      null,
      4,
    ) + '\n'
  )
}

function write(root: string, rel: string, data: string | Uint8Array): void {
  const path = root + rel
  mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true })
  writeFileSync(path, data)
}

// ── small fixtures ─────────────────────────────────────────────────────────

interface Plan {
  chan: Chan
  count: number
  from: number
  to: number
  videos: { id: string; title: string }[]
}

function makeSmall() {
  const rng = makeRng(20261130)
  const { int, pick, shuffle, id } = rng
  let videoSeq = 100

  const newChan = (name: string): Chan => ({ id: id(22, 'UC'), name })
  const newVideos = (n: number) =>
    Array.from({ length: n }, () => ({ id: id(11), title: videoTitle(videoSeq++) }))

  // 40 subscriptions: 4 never watched, 6 stale, 8 rare, 22 frequent. Plus 10 unsubscribed.
  const cats = [
    ...Array<string>(4).fill('never'),
    ...Array<string>(6).fill('stale'),
    ...Array<string>(8).fill('rare'),
    ...Array<string>(22).fill('frequent'),
  ]
  const subSpecs = shuffle(cats.map((cat) => ({ cat, chan: newChan('') })))
  subSpecs.forEach((s, i) => {
    s.chan.name = i % 3 === 0 ? `가짜 채널 ${pad(i + 1)}` : `Fake Channel ${pad(i + 1)}`
  })
  subSpecs[5].chan.name = 'Fake Channel, Vol. 6'
  subSpecs[11].chan.name = 'Fake "Quoted" Channel 12'
  subSpecs[17].chan.name = '가짜 채널, 시즌 2'
  const subs = subSpecs.map((s) => s.chan)
  const unsub = Array.from({ length: 10 }, (_, i) => newChan(`Fake Unsubscribed ${pad(i + 1)}`))
  const advertisers = Array.from({ length: 4 }, (_, i) => newChan(`Fake Advertiser ${pad(i + 1)}`))
  const artists = Array.from({ length: 5 }, (_, i) => newChan(`Fake Artist ${pad(i + 1)} - Topic`))

  const KEPT_TARGET = 253
  const plans: Plan[] = []
  const frequent: Plan[] = []
  const recentEnd = NOW - 3_600_000
  for (const s of subSpecs) {
    if (s.cat === 'never') continue
    const videos = newVideos(int(3, 9))
    if (s.cat === 'stale') {
      plans.push({
        chan: s.chan,
        count: int(2, 6),
        from: NOW - 1090 * DAY,
        to: NOW - 400 * DAY,
        videos,
      })
    } else if (s.cat === 'rare') {
      const recent = {
        chan: s.chan,
        count: int(1, 2),
        from: NOW - 340 * DAY,
        to: NOW - 100 * DAY,
        videos,
      }
      const older = {
        chan: s.chan,
        count: int(0, 3),
        from: NOW - 1090 * DAY,
        to: NOW - 370 * DAY,
        videos,
      }
      plans.push(recent, older)
    } else {
      const p = {
        chan: s.chan,
        count: frequent.length < 3 ? 22 : int(6, 12),
        from: NOW - 365 * DAY,
        to: recentEnd,
        videos,
      }
      frequent.push(p)
      plans.push(p)
    }
  }
  const unsubPlans = unsub.map((chan) => ({
    chan,
    count: int(2, 6),
    from: SPAN_START + DAY,
    to: recentEnd,
    videos: newVideos(int(2, 5)),
  }))
  plans.push(...unsubPlans)

  // Pad or trim the frequent channels so kept lands exactly on the target.
  let sum = plans.reduce((n, p) => n + p.count, 0)
  for (let i = 0; sum < KEPT_TARGET; i++, sum++) frequent[i % frequent.length].count++
  for (let i = 0; sum > KEPT_TARGET; i++) {
    const p = frequent[i % frequent.length]
    if (p.count > 6) {
      p.count--
      sum--
    }
  }

  const usedTimes = new Set<number>()
  const makeTime = (from: number, to: number): number => {
    let t = from + Math.floor(rng.next() * (to - from))
    if (rng.next() < 0.15) t = Math.floor(t / 1000) * 1000
    while (usedTimes.has(t)) t += 1000
    usedTimes.add(t)
    return t
  }
  usedTimes.add(NOW)
  const minTime = SPAN_START + 3_600_123
  usedTimes.add(minTime)

  const kept: Raw[] = []
  for (const p of plans) {
    for (let i = 0; i < p.count; i++) {
      const v = pick(p.videos)
      // Frequent channels lean recent so the 90d window is populated.
      const recent = frequent.includes(p) && rng.next() < 0.45
      const from = recent ? NOW - 90 * DAY : p.from
      kept.push({
        kind: 'video',
        time: makeTime(from, p.to),
        videoId: v.id,
        title: v.title,
        channel: p.chan,
        withSubs: true,
      })
    }
  }
  // Pin the global newest and oldest entries to kept events.
  const newest = kept.find((r) => r.channel === frequent[0].chan)!
  const oldest = kept.find((r) => unsub.includes(r.channel!))!
  newest.time = NOW
  oldest.time = minTime
  // 25 of the kept watches are Shorts.
  const shortIdx = shuffle(kept.map((_, i) => i)).slice(0, 25)
  for (const i of shortIdx) kept[i].kind = 'short'

  const others: Raw[] = []
  const add = (kind: Kind, n: number, make: (i: number) => Partial<Raw>) => {
    for (let i = 0; i < n; i++) {
      const base: Raw = {
        kind,
        time: makeTime(SPAN_START + DAY, NOW - DAY),
        videoId: id(11),
        title: '',
        channel: null,
        withSubs: false,
      }
      others.push({ ...base, ...make(i) })
    }
  }
  add('ad', 12, (i) => ({
    title: `Fake ad ${i + 1}`,
    channel: advertisers[i % 4],
    withSubs: i % 2 === 0,
  }))
  add('music', 20, (i) => {
    const t = i % 8 // some songs are played repeatedly
    return { title: `Fake song ${t + 1}`, channel: artists[t % 5], withSubs: true }
  })
  add('removed', 10, () => ({}))
  add('removedBare', 3, () => ({}))
  add('noChannel', 2, (i) => ({ title: `Fake handle-only video ${i + 1}` }))
  // Community posts (from subscribed channels) and posts that are gone: not watches.
  add('post', 4, (i) => ({
    title: `Fake post ${i + 1} & 'news'`,
    channel: subs[(i * 7) % subs.length],
    withSubs: true,
    postId: id(32, 'Ugkx'),
  }))
  add('postGone', 3, () => ({}))

  const all = [...kept, ...others].sort((a, b) => b.time - a.time)
  const keptIds = [...new Set(kept.map((r) => r.channel!.id))].sort()
  const expected = {
    total: all.length,
    kept: kept.length,
    ads: others.filter((r) => r.kind === 'ad').length,
    music: others.filter((r) => r.kind === 'music').length,
    nonWatch: others.filter((r) => r.kind === 'post' || r.kind === 'postGone').length,
    unknownChannel: others.filter((r) => r.kind.startsWith('removed') || r.kind === 'noChannel')
      .length,
    subscriptions: subs.length,
    shorts: kept.filter((r) => r.kind === 'short').length,
    keptChannelIds: keptIds,
    subscriptionIds: subs.map((c) => c.id),
    latestTime: new Date(all[0].time).toISOString(),
    earliestTime: new Date(all[all.length - 1].time).toISOString(),
  }

  // Distractors for the zip files.
  const searchHistory =
    JSON.stringify(
      Array.from({ length: 8 }, (_, i) => {
        const q = `fake query ${i + 1}`
        return {
          header: 'YouTube',
          title: `Searched for ${q}`,
          titleUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
          time: new Date(NOW - (i + 1) * 3 * DAY).toISOString(),
          products: ['YouTube'],
          activityControls: ['YouTube search history'],
        }
      }),
      null,
      4,
    ) + '\n'
  const ownChannel = `Channel ID,Channel Title (Original),Channel Visibility\r\n${id(22, 'UC')},Fake Own Channel,Public\r\n`
  const searchHistoryHtml = htmlPage(
    Array.from({ length: 8 }, (_, i) => {
      const q = `fake query ${i + 1}`
      const link = a(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, q)
      return (
        '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">' +
        '<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">YouTube<br></p></div>' +
        `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${link}\u00a0검색함<br>` +
        `${htmlDate(NOW - (i + 1) * 3 * DAY, 'ko', i)}<br></div></div></div>`
      )
    }).join(''),
  )
  const archiveHtml =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Fake Takeout</title></head><body>Fake archive browser</body></html>\n'

  const histEn = historyJson(all, 'en')
  const histKo = historyJson(all, 'ko')
  const htmlEn = historyHtml(all, 'en')
  const htmlKo = historyHtml(all, 'ko')
  const subsEn = subscriptionsCsv(subs, 'en')
  const subsKo = subscriptionsCsv(subs, 'ko')
  const zipOpts = { mtime: new Date(Date.UTC(2026, 11, 1)) }
  const zip = (files: Record<string, string>) =>
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), zipOpts)

  const koDir = 'Takeout/YouTube 및 YouTube Music/'
  const enDir = 'Takeout/YouTube and YouTube Music/'
  return {
    files: {
      'en/watch-history.json': histEn,
      'ko/watch-history.json': histKo,
      'en/watch-history.html': htmlEn,
      'ko/watch-history.html': htmlKo,
      'en/subscriptions.csv': subsEn,
      'ko/subscriptions.csv': subsKo,
      'takeout-ko.zip': zip({
        [`${koDir}시청 기록/시청 기록.json`]: histKo,
        [`${koDir}시청 기록/검색 기록.json`]: searchHistory,
        [`${koDir}구독정보/구독정보.csv`]: subsKo,
        [`${koDir}채널/채널.csv`]: ownChannel,
        'Takeout/archive_browser.html': archiveHtml,
      }),
      'takeout-ko-html.zip': zip({
        [`${koDir}시청 기록/시청 기록.html`]: htmlKo,
        [`${koDir}시청 기록/검색 기록.html`]: searchHistoryHtml,
        [`${koDir}구독정보/구독정보.csv`]: subsKo,
        [`${koDir}채널/채널.csv`]: ownChannel,
        'Takeout/archive_browser.html': archiveHtml,
      }),
      'takeout-en.zip': zip({
        [`${enDir}history/watch-history.json`]: histEn,
        [`${enDir}history/search-history.json`]: searchHistory,
        [`${enDir}subscriptions/subscriptions.csv`]: subsEn,
        [`${enDir}channels/channel.csv`]: ownChannel,
        'Takeout/archive_browser.html': archiveHtml,
      }),
      'expected.json': JSON.stringify(expected, null, 2) + '\n',
    } as Record<string, string | Uint8Array>,
    expected,
  }
}

// ── big perf sample ────────────────────────────────────────────────────────

function makeBig() {
  const rng = makeRng(424242)
  const { int, pick, id } = rng
  const chans: { chan: Chan; videos: { id: string; title: string }[] }[] = []
  let videoSeq = 1
  for (let i = 0; i < 1000; i++) {
    const videos = Array.from({ length: int(5, 30) }, () => ({
      id: id(11),
      title: videoTitle(videoSeq++),
    }))
    chans.push({ chan: { id: id(22, 'UC'), name: `Fake Channel ${i + 1}` }, videos })
  }
  // Zipf-ish popularity: cumulative weights over channel index.
  const cum: number[] = []
  let acc = 0
  for (let i = 0; i < chans.length; i++) cum.push((acc += 1 / (i + 1) ** 0.9))
  const pickChan = () => {
    const x = rng.next() * acc
    let lo = 0
    let hi = cum.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cum[mid] < x) lo = mid + 1
      else hi = mid
    }
    return chans[lo]
  }

  const raws: Raw[] = []
  for (let i = 0; i < 100_000; i++) {
    let time = SPAN_START + Math.floor(rng.next() * (NOW - SPAN_START))
    if (rng.next() < 0.15) time = Math.floor(time / 1000) * 1000
    const c = pickChan()
    const v = pick(c.videos)
    const roll = rng.next()
    let kind: Kind = 'video'
    let withSubs = true
    if (roll < 0.04) {
      kind = 'ad'
      withSubs = rng.next() < 0.5
    } else if (roll < 0.1) kind = 'music'
    else if (roll < 0.13) {
      kind = rng.next() < 0.25 ? 'removedBare' : 'removed'
      withSubs = false
    } else if (roll < 0.19) kind = 'short'
    raws.push({ kind, time, videoId: v.id, title: v.title, channel: c.chan, withSubs })
  }
  raws.sort((a, b) => b.time - a.time)

  const subs = Array.from({ length: 300 }, (_, i) => chans[i * 3 + (i % 3)].chan) // mixes popular and tail
  return {
    'big/watch-history.json': historyJson(raws, 'en'),
    'big/subscriptions.csv': subscriptionsCsv(subs, 'en'),
  }
}

const root = fileURLToPath(new URL('../tests/fixtures/', import.meta.url))
if (process.argv.includes('--big')) {
  const t0 = performance.now()
  for (const [rel, data] of Object.entries(makeBig())) write(root, rel, data)
  console.log(`big fixtures written in ${Math.round(performance.now() - t0)} ms`)
} else {
  const { files, expected } = makeSmall()
  for (const [rel, data] of Object.entries(files)) write(root, rel, data)
  const { keptChannelIds, subscriptionIds, ...counts } = expected
  console.log(
    counts,
    `keptChannelIds=${keptChannelIds.length}`,
    `subscriptionIds=${subscriptionIds.length}`,
  )
}

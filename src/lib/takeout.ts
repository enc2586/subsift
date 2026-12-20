// Pure parsing rules for Google Takeout YouTube files. No DOM, no I/O.
import type { ParseCounts, Subscription, WatchEvent } from './types'

export interface ParseOptions {
  /** Keep entries whose header is "YouTube Music". Default false. */
  includeMusic?: boolean
}

interface RawEntry {
  header?: unknown
  title?: unknown
  titleUrl?: unknown
  subtitles?: unknown
  time?: unknown
  details?: unknown
}

const CHANNEL_ID_RE = /^UC[\w-]{22}$/
const CHANNEL_IN_URL_RE = /\/channel\/(UC[\w-]{22})/
const VIDEO_ID_RE = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/
// Ads: "From Google Ads" in English. Other locales are matched loosely.
const AD_DETAIL_RE = /google\s*ads|google\s*광고|광고/i

export function channelIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  return CHANNEL_IN_URL_RE.exec(url)?.[1] ?? null
}

export function videoIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  return VIDEO_ID_RE.exec(url)?.[1] ?? null
}

/** Remove the account-language wrapper from a history title. Only English and Korean. */
export function stripTitle(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let t = raw.trim()
  if (t.startsWith('Watched ')) t = t.slice('Watched '.length)
  // Korean: "<title> 을(를) 시청했습니다." (space before 을(를) is sometimes absent)
  t = t.replace(/\s*을\(를\)\s*시청했습니다\.?$/, '')
  return t.trim()
}

function isAd(details: unknown): boolean {
  if (!Array.isArray(details)) return false
  return details.some(
    (d) =>
      d && typeof d === 'object' && AD_DETAIL_RE.test(String((d as { name?: unknown }).name ?? '')),
  )
}

// A titleUrl that points at a video. Anything else (posts, searches, channels) is not a watch.
const WATCH_URL_RE = /\/watch\?|\/shorts\/|youtu\.be\/|\/embed\/|\/live\//
// Titles of link-less activity that is not a watch: "Viewed a post that is no longer
// available", "더 이상 사용할 수 없는 게시물을 조회함", "… 목록을 확인함", "… 검색함".
const NON_WATCH_TITLE_RE =
  /^(?:Viewed|Searched|Visited|Liked|Disliked|Subscribed|Commented|Answered|Voted|Shared)\b|조회함|확인함|검색함|게시물/

/**
 * Not a video watch. With a titleUrl: the URL is not a video URL (e.g. /post/…).
 * Without one: the title reads like another activity. Link-less titles we do not
 * recognise (removed videos, unknown locales) stay watches and end up in unknownChannel.
 */
function isNonWatch(item: RawEntry): boolean {
  if (typeof item.titleUrl === 'string' && item.titleUrl !== '') {
    return !WATCH_URL_RE.test(item.titleUrl)
  }
  return typeof item.title === 'string' && NON_WATCH_TITLE_RE.test(item.title.trim())
}

/**
 * Applies the parsing rules to watch-history entries (the parsed JSON array, or the
 * output of parseHistoryHtml). Exclusion order: music → ads → nonWatch → unknownChannel;
 * every entry lands in exactly one bucket, so the counts sum to `total`. `badDate` is not a
 * bucket: it counts the unknownChannel entries that had no readable time.
 */
export function parseWatchHistory(
  data: unknown,
  opts: ParseOptions = {},
): { events: WatchEvent[]; counts: ParseCounts } {
  if (!Array.isArray(data)) throw new Error('watch history JSON is not an array')
  const counts: ParseCounts = {
    total: data.length,
    kept: 0,
    ads: 0,
    music: 0,
    nonWatch: 0,
    unknownChannel: 0,
    badDate: 0,
  }
  const events: WatchEvent[] = []

  for (const item of data as RawEntry[]) {
    if (!item || typeof item !== 'object') {
      counts.unknownChannel++
      continue
    }
    // Rule 2: YouTube Music
    if (item.header === 'YouTube Music' && !opts.includeMusic) {
      counts.music++
      continue
    }
    // Rule 3: ads
    if (isAd(item.details)) {
      counts.ads++
      continue
    }
    // Community posts, searches and other non-video activity
    if (isNonWatch(item)) {
      counts.nonWatch++
      continue
    }
    // Rule 4: no channel
    const sub = Array.isArray(item.subtitles)
      ? (item.subtitles[0] as { url?: unknown; name?: unknown })
      : undefined
    const channelId = channelIdFromUrl(sub?.url)
    const watchedAt = typeof item.time === 'string' ? Date.parse(item.time) : NaN
    if (!channelId || Number.isNaN(watchedAt)) {
      counts.unknownChannel++
      if (Number.isNaN(watchedAt)) counts.badDate++
      continue
    }
    const url = typeof item.titleUrl === 'string' ? item.titleUrl : ''
    events.push({
      videoId: videoIdFromUrl(url),
      channelId,
      watchedAt,
      isShorts: url.includes('/shorts/'),
      title: stripTitle(item.title),
      ...(typeof sub?.name === 'string' && sub.name.trim()
        ? { channelTitle: sub.name.trim() }
        : {}),
    })
  }
  counts.kept = events.length
  return { events, counts }
}

/** RFC 4180 CSV → rows. Handles quotes, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/**
 * subscriptions.csv → list. Reads columns by position (0 id, 1 url, 2 title) because
 * header names change with account language. Rows whose first column is not a
 * channel ID (header, blank lines) are skipped.
 */
export function parseSubscriptions(text: string): Subscription[] {
  const seen = new Set<string>()
  const out: Subscription[] = []
  for (const row of parseCsv(text)) {
    const id = (row[0] ?? '').trim()
    if (!CHANNEL_ID_RE.test(id) || seen.has(id)) continue
    seen.add(id)
    out.push({
      channelId: id,
      url: (row[1] ?? '').trim() || `https://www.youtube.com/channel/${id}`,
      title: (row[2] ?? '').trim() || id,
    })
  }
  return out
}

// ── File detection (zip entries have localized names) ─────────────────────

export type FileKind = 'history' | 'subscriptions' | 'other'

/** Guess from the path alone. */
export function kindFromName(path: string): FileKind | null {
  // macOS tools can write NFD (decomposed) Hangul into zip names.
  const name = (path.split('/').pop() ?? path).normalize('NFC')
  if (/^watch-history\.(?:json|html?)$/i.test(name) || /^시청\s*기록\.(?:json|html?)$/i.test(name))
    return 'history'
  if (/^subscriptions\.csv$/i.test(name) || /^구독\s*정보\.csv$/.test(name)) return 'subscriptions'
  if (/\.(?:json|html?)$/i.test(name) && /search|검색/i.test(name)) return 'other'
  return null
}

/** Content sniff for a parsed JSON value: is this the watch history? */
export function looksLikeWatchHistory(data: unknown): boolean {
  if (!Array.isArray(data) || data.length === 0) return false
  const sample = data.slice(0, 200) as RawEntry[]
  let timed = 0
  let watchUrls = 0
  for (const e of sample) {
    if (!e || typeof e !== 'object') continue
    if (typeof e.time === 'string') timed++
    if (typeof e.titleUrl === 'string' && /\/watch\?|\/shorts\//.test(e.titleUrl)) watchUrls++
  }
  return timed / sample.length >= 0.9 && watchUrls / sample.length >= 0.5
}

/** Content sniff for CSV text: is this the subscriptions list? */
export function looksLikeSubscriptions(text: string): boolean {
  const rows = parseCsv(text.slice(0, 20_000)).slice(0, 10)
  return rows.some(
    (r) => CHANNEL_ID_RE.test((r[0] ?? '').trim()) && /youtube\.com\/channel\/UC/.test(r[1] ?? ''),
  )
}

// ── HTML watch history ("시청 기록.html" / "watch-history.html") ─────────────
//
// Takeout's default history format. One entry per
//   <div class="outer-cell …"><div class="mdl-grid">
//     <div class="header-cell …"><p class="mdl-typography--title">YouTube<br></p></div>
//     <div class="content-cell … mdl-typography--body-1">ACTIVITY<br>CHANNEL LINK<br>DATE<br></div>
//     <div class="content-cell … mdl-typography--body-1 mdl-typography--text-right"></div>
//     <div class="content-cell … mdl-typography--caption"><b>제품:</b><br>&emsp;YouTube<br>…</div>
//   </div></div>
// Files reach 100+ MB, so the scan walks the string with indexOf and only slices the
// small cells of each entry. No DOMParser (not available in Workers).

const ENTRY_MARK = '<div class="outer-cell'
const HEADER_MARK = 'mdl-typography--title">'
const BODY_MARK = 'mdl-typography--body-1">'
const CAPTION_MARK = 'mdl-typography--caption">'
const BR_RE = /<br\s*\/?>/i
const LINK_RE = /<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i
const DETAILS_LABEL_RE = /^(?:details|세부\s*정보|詳細|detalles|détails)\s*:?$/i

/** How much of an HTML file `looksLikeWatchHistoryHtml` wants (the file opens with ~140 KB of CSS). */
export const HTML_SNIFF_CHARS = 512 * 1024

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  emsp: '\u2003',
  ensp: '\u2002',
  thinsp: '\u2009',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
}

/** Decodes numeric and common named HTML entities. Unknown names are left as is. */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#\d{1,7}|#[xX][\da-fA-F]{1,6}|[a-zA-Z]+);/g, (m, ref: string) => {
    if (ref[0] === '#') {
      const code =
        ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
    }
    const name = ref.toLowerCase()
    return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : m
  })
}

/** Text content of an HTML fragment (tags dropped, entities decoded). */
function htmlText(s: string): string {
  return decodeEntities(s.includes('<') ? s.replace(/<[^>]*>/g, '') : s)
}

// Time zone abbreviations seen in Takeout dates → UTC offset in minutes.
const TZ_OFFSETS: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  Z: 0,
  WET: 0,
  WEST: 60,
  BST: 60,
  CET: 60,
  CEST: 120,
  EET: 120,
  EEST: 180,
  MSK: 180,
  IST: 330,
  ICT: 420,
  WIB: 420,
  SGT: 480,
  HKT: 480,
  PHT: 480,
  AWST: 480,
  KST: 540,
  JST: 540,
  ACST: 570,
  ACDT: 630,
  AEST: 600,
  AEDT: 660,
  NZST: 720,
  NZDT: 780,
  HST: -600,
  AKST: -540,
  AKDT: -480,
  PST: -480,
  PDT: -420,
  MST: -420,
  MDT: -360,
  CST: -360,
  CDT: -300,
  EST: -300,
  EDT: -240,
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

// 2026. 12. 11. 오후 11:43:26 KST
const KO_DATE_RE =
  /^(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*(오전|오후)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(.*)$/
// Dec 11, 2026, 11:43:26 PM KST
const EN_MDY_RE =
  /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([AaPp])\.?[Mm]\.?(?![A-Za-z]))?\s*(.*)$/
// 11 Dec 2026, 23:43:26 GMT
const EN_DMY_RE =
  /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([AaPp])\.?[Mm]\.?(?![A-Za-z]))?\s*(.*)$/
const NUMERIC_TZ_RE = /^(?:GMT|UTC)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i

function tzOffset(tz: string, fallback: number): number {
  const t = tz.trim()
  if (t === '') return fallback
  const abbr = t.toUpperCase()
  if (Object.hasOwn(TZ_OFFSETS, abbr)) return TZ_OFFSETS[abbr]
  const m = NUMERIC_TZ_RE.exec(t)
  if (m) {
    const mins = Number(m[2]) * 60 + Number(m[3] ?? 0)
    return m[1] === '-' ? -mins : mins
  }
  return fallback
}

function toUtcMs(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  half: 'am' | 'pm' | null,
  offsetMin: number,
): number | null {
  if (half) {
    if (h < 1 || h > 12) return null
    if (h === 12) h = 0
    if (half === 'pm') h += 12
  }
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return null
  const local = Date.UTC(y, mo - 1, d, h, mi, s)
  if (new Date(local).getUTCDate() !== d) return null // e.g. Feb 30
  return local - offsetMin * 60_000
}

/**
 * Parses a Takeout HTML date line to Unix ms. Korean ("2026. 12. 11. 오후 11:43:26 KST")
 * and English ("Dec 11, 2026, 11:43:26 PM KST", "11 Dec 2026, 23:43:26 GMT") forms.
 * The time is local to the trailing zone; an unknown or missing zone uses
 * `fallbackTzOffsetMinutes`. Returns null when the line is not a date.
 */
export function parseTakeoutDate(raw: string, fallbackTzOffsetMinutes = 0): number | null {
  const s = raw.replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ').trim()
  let m = KO_DATE_RE.exec(s)
  if (m) {
    const half = m[4] === '오전' ? 'am' : m[4] === '오후' ? 'pm' : null
    return toUtcMs(
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      Number(m[5]),
      Number(m[6]),
      Number(m[7] ?? 0),
      half,
      tzOffset(m[8], fallbackTzOffsetMinutes),
    )
  }
  let mon: string
  let day: string
  m = EN_MDY_RE.exec(s)
  if (m) {
    mon = m[1]
    day = m[2]
  } else {
    m = EN_DMY_RE.exec(s)
    if (!m) return null
    mon = m[2]
    day = m[1]
  }
  const monKey = mon.slice(0, 3).toLowerCase()
  if (!Object.hasOwn(MONTHS, monKey)) return null
  const mo = MONTHS[monKey]
  const half = m[7] ? (m[7].toLowerCase() === 'a' ? 'am' : 'pm') : null
  return toUtcMs(
    Number(m[3]),
    mo,
    Number(day),
    Number(m[4]),
    Number(m[5]),
    Number(m[6] ?? 0),
    half,
    tzOffset(m[8], fallbackTzOffsetMinutes),
  )
}

/** The JSON-Takeout-shaped object parseHistoryHtml emits for each entry. */
export interface HtmlHistoryEntry {
  header: string
  /**
   * The whole activity line as text, i.e. the same locale-wrapped form the JSON export
   * uses ("Watched <title>", "<title> 을(를) 시청했습니다."). stripTitle removes the wrapper.
   */
  title: string
  titleUrl?: string
  subtitles?: { name: string; url: string }[]
  /** ISO 8601 (UTC). Missing when the date line could not be parsed. */
  time?: string
  details?: { name: string }[]
}

function cellEnd(html: string, from: number, limit: number): number {
  const i = html.indexOf('</div>', from)
  return i < 0 || i > limit ? limit : i
}

function markIn(html: string, mark: string, from: number, limit: number): number {
  const i = html.indexOf(mark, from)
  return i < 0 || i >= limit ? -1 : i + mark.length
}

function captionDetails(caption: string): { name: string }[] {
  const out: { name: string }[] = []
  let i = caption.indexOf('<b>')
  while (i >= 0) {
    const labelEnd = caption.indexOf('</b>', i)
    if (labelEnd < 0) break
    const next = caption.indexOf('<b>', labelEnd)
    const label = htmlText(caption.slice(i + 3, labelEnd)).trim()
    if (DETAILS_LABEL_RE.test(label)) {
      const block = caption.slice(labelEnd + 4, next < 0 ? caption.length : next)
      for (const part of block.split(BR_RE)) {
        const name = htmlText(part).trim()
        if (name) out.push({ name })
      }
    }
    i = next
  }
  return out
}

function parseEntry(
  html: string,
  start: number,
  end: number,
  fallbackTz: number,
): HtmlHistoryEntry {
  let header = ''
  const h = markIn(html, HEADER_MARK, start, end)
  if (h >= 0) {
    let hEnd = html.indexOf('<', h)
    if (hEnd < 0 || hEnd > end) hEnd = end
    header = htmlText(html.slice(h, hEnd)).trim()
  }
  const entry: HtmlHistoryEntry = { header, title: '' }

  const b = markIn(html, BODY_MARK, start, end)
  if (b < 0) return entry
  const bEnd = cellEnd(html, b, end)
  const lines = html
    .slice(b, bEnd)
    .split(BR_RE)
    .map((l) => l.trim())
    .filter((l) => l !== '')
  if (lines.length === 0) return entry

  // Line 1: the activity, with or without a link.
  const first = lines[0]
  const link = LINK_RE.exec(first)
  if (link) {
    const wrap = (s: string) => htmlText(s).replace(/\u00a0/g, ' ')
    const pre = wrap(first.slice(0, link.index))
    const post = wrap(first.slice(link.index + link[0].length))
    entry.title = (pre + htmlText(link[2]) + post).trim()
    entry.titleUrl = decodeEntities(link[1])
  } else {
    entry.title = htmlText(first)
      .replace(/\u00a0/g, ' ')
      .trim()
  }

  // Last line: the date. Lines between: channel link(s).
  let rest = lines.length - 1
  if (rest >= 1) {
    const t = parseTakeoutDate(htmlText(lines[rest]), fallbackTz)
    if (t !== null) entry.time = new Date(t).toISOString()
    else rest++ // no date line: everything after line 1 may be a channel
  }
  for (let i = 1; i < rest && i < lines.length; i++) {
    const c = LINK_RE.exec(lines[i])
    if (c) {
      entry.subtitles = [{ name: htmlText(c[2]).trim(), url: decodeEntities(c[1]) }]
      break
    }
  }

  const c = markIn(html, CAPTION_MARK, bEnd, end)
  if (c >= 0) {
    const details = captionDetails(html.slice(c, cellEnd(html, c, end)))
    if (details.length) entry.details = details
  }
  return entry
}

/**
 * Parses a Takeout HTML watch history into the same objects the JSON export contains
 * (`header`, `title`, `titleUrl`, `subtitles`, `time`, `details`), newest first as in the
 * file, so the result goes straight into parseWatchHistory. Community-post views keep
 * their /post/ URL as titleUrl and link-less activity keeps its text as title, which
 * parseWatchHistory counts as nonWatch.
 */
export function parseHistoryHtml(
  html: string,
  opts: { fallbackTzOffsetMinutes?: number } = {},
): HtmlHistoryEntry[] {
  const fallbackTz = opts.fallbackTzOffsetMinutes ?? 0
  const out: HtmlHistoryEntry[] = []
  let start = html.indexOf(ENTRY_MARK)
  while (start >= 0) {
    const next = html.indexOf(ENTRY_MARK, start + ENTRY_MARK.length)
    const end = next < 0 ? html.length : next
    out.push(parseEntry(html, start, end, fallbackTz))
    start = next
  }
  return out
}

/**
 * Content sniff for the start of an HTML file (pass at least HTML_SNIFF_CHARS; the entries
 * come after ~140 KB of CSS): Takeout activity cells whose links are mostly videos.
 * Search history (results?search_query= links) is rejected.
 */
export function looksLikeWatchHistoryHtml(head: string): boolean {
  const first = head.indexOf(ENTRY_MARK)
  if (first < 0) return false
  const count = (needle: string) => {
    let n = 0
    for (let i = head.indexOf(needle, first); i >= 0; i = head.indexOf(needle, i + 1)) n++
    return n
  }
  const watch = count('youtube.com/watch?v=') + count('youtube.com/shorts/')
  const search = count('/results?search_query=')
  return watch > 0 && watch > search
}

/** Korean display formatting helpers. Pure; no locale-dependent Intl number output. */

const DAY = 86_400_000
export const MONTH_DAYS = 30.44

/**
 * Relative time in Korean, measured from `from` back to `now` (the reference time, i.e. the
 * latest watch in history — not the wall clock).
 *
 * <1 day → "오늘", 1 → "어제", 2–6 → "N일 전", 7–29 → "N주 전", 30–364 → "N개월 전",
 * 365+ → "N년 전". A `from` after `now` counts as "오늘".
 */
export function relativeKo(from: number, now: number): string {
  const days = Math.floor((now - from) / DAY)
  if (days < 1) return '오늘'
  if (days === 1) return '어제'
  if (days < 7) return `${days}일 전`
  if (days < 30) return `${Math.floor(days / 7)}주 전`
  if (days < 365) return `${Math.max(1, Math.floor(days / MONTH_DAYS))}개월 전`
  return `${Math.floor(days / 365)}년 전`
}

/**
 * Large counts the way YouTube shows them in Korean: 987 → "987", 1234 → "1.2천",
 * 12345 → "1.2만", 123456 → "12만", 123456789 → "1.2억".
 */
export function compactKo(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0'
  const fmt = (v: number) => (v < 10 ? String(Math.floor(v * 10) / 10) : String(Math.floor(v)))
  if (n < 1_000) return String(Math.round(n))
  if (n < 10_000) return `${fmt(n / 1_000)}천`
  if (n < 100_000_000) return `${fmt(n / 10_000)}만`
  return `${fmt(n / 100_000_000)}억`
}

/** Video length like YouTube's badge: 75 → "1:15", 3723 → "1:02:03". */
export function clock(sec: number): string {
  const t = Math.max(0, Math.round(sec))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = String(t % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Integer with thousands separators: 12345 → "12,345". Non-integers are rounded. */
export function count(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const r = Math.round(n)
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return r < 0 ? `-${s}` : s
}

/**
 * Ratio (0..1) as a percentage with one decimal: 0.0213 → "2.1%".
 * Non-zero values that would round to 0.0 show as "<0.1%".
 */
export function pct(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return '0%'
  if (x < 0.0005) return '<0.1%'
  const v = (x * 100).toFixed(1)
  return `${v.endsWith('.0') ? v.slice(0, -2) : v}%`
}

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * "YYYY-MM-DD". `tzOffsetMinutes` is minutes to add to UTC (e.g. 540 for KST);
 * defaults to the runtime's local offset at that instant.
 */
export function ymd(ms: number, tzOffsetMinutes?: number): string {
  const off = tzOffsetMinutes ?? -new Date(ms).getTimezoneOffset()
  const d = new Date(ms + off * 60_000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** First user-perceived character (grapheme) of a title, uppercased; "?" if blank. */
export function initial(title: string): string {
  const t = title.trim()
  if (!t) return '?'
  let first: string
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    first = seg.segment(t)[Symbol.iterator]().next().value?.segment ?? t[0]
  } else {
    first = Array.from(t)[0]
  }
  return first.toUpperCase()
}

/** Deterministic hue (0..359) from a string, e.g. a channel ID (FNV-1a). */
export function hueOf(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % 360
}

/** Duration in Korean: 45000 → "12시간 30분", 2700 → "45분", 30 → "1분 미만", 0 → "0분". */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0분'
  if (sec < 60) return '1분 미만'
  const totalMin = Math.round(sec / 60)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (h === 0) return `${m}분`
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`
}

/** Narrow duration for small tiles: 600 → "10분", 6000 → "1.7시간", 260000 → "72시간". */
export function shortDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0분'
  const min = Math.round(sec / 60)
  if (min < 1) return '1분 미만'
  if (min < 60) return `${min}분`
  const h = sec / 3600
  return h < 10
    ? `${(Math.round(h * 10) / 10).toFixed(1).replace(/\.0$/, '')}시간`
    : `${count(h)}시간`
}

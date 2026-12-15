/**
 * Locale-independent display helpers. Pure; no Intl number output. Words and units that change
 * with the language (relative time, durations, months) live in `i18n/core.ts`.
 */

export const MONTH_DAYS = 30.44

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

/** One of the eight profile colours (--av-0 … --av-7) for a channel, as a CSS value for `--av`. */
export function avatarColor(id: string): string {
  return `var(--av-${hueOf(id) % 8})`
}

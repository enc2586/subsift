/** Shorts vs long-form: how one watch is classified and which side leads. Pure. */
import { SHORTS_MAX_SECONDS } from './analysis'
import type { FormatCounts, WatchEvent } from './types'
import type { MessageKey } from './i18n/core'

export type VideoFormat = 'short' | 'long' | 'unknown'

/**
 * `durationSec` comes from the YouTube API (hosted lookups). Takeout records Shorts as ordinary
 * `watch?v=` links, so without a length only a `/shorts/` URL tells anything. 0 is what the API
 * reports for live streams, which are long-form.
 */
export function formatOf(
  e: Pick<WatchEvent, 'isShorts'>,
  durationSec: number | null | undefined,
): VideoFormat {
  if (e.isShorts) return 'short'
  if (typeof durationSec !== 'number') return 'unknown'
  return durationSec > 0 && durationSec <= SHORTS_MAX_SECONDS ? 'short' : 'long'
}

/** Which format was watched more, or null when no watch could be classified. */
export function formatLean(c: FormatCounts): 'short' | 'long' | 'even' | null {
  if (c.short + c.long === 0) return null
  return c.short === c.long ? 'even' : c.short > c.long ? 'short' : 'long'
}

export const LEAN_KEY = {
  short: 'format.leanShort',
  long: 'format.leanLong',
  even: 'format.leanEven',
} as const satisfies Record<'short' | 'long' | 'even', MessageKey>

export interface FormatSplitRow extends FormatCounts {
  label: string
  total: number
}

export interface SummarizedFormatSplitRow extends FormatSplitRow {
  known: number
  unknown: number
  shortRatio: number | null
}

export interface FormatSplitSummary {
  lead: SummarizedFormatSplitRow
  lean: 'short' | 'long' | 'even'
  rows: SummarizedFormatSplitRow[]
}

/** Summarizes format split rows; returns null when no row has a classified watch. */
export function summarizeFormatSplit(rows: readonly FormatSplitRow[]): FormatSplitSummary | null {
  const enriched: SummarizedFormatSplitRow[] = rows.map((r) => {
    const known = r.short + r.long
    return {
      ...r,
      known,
      unknown: Math.max(0, r.total - known),
      shortRatio: known > 0 ? r.short / known : null,
    }
  })
  const lead = enriched.find((r) => r.known > 0)
  if (!lead) return null
  const lean = formatLean(lead)
  if (!lean) return null
  return { lead, lean, rows: enriched }
}

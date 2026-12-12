/** Shorts vs long-form: how one watch is classified and which side leads. Pure. */
import { SHORTS_MAX_SECONDS } from './analysis'
import type { FormatCounts, WatchEvent } from './types'
import type { MessageKey } from './i18n/core'

export type VideoFormat = 'short' | 'long' | 'unknown'

/**
 * `durationSec` comes from the YouTube API (server analysis). Takeout records Shorts as ordinary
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

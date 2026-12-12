/** Shorts vs long-form: how one watch is classified and which side leads. Pure. */
import { SHORTS_MAX_SECONDS } from './analysis'
import type { FormatCounts, WatchEvent } from './types'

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

export const LEAN_LABEL = {
  short: '숏폼을 더 많이 봤어요',
  long: '롱폼을 더 많이 봤어요',
  even: '숏폼과 롱폼을 비슷하게 봤어요',
} as const

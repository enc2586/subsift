// How well an import went, from the parser's counts alone. Pure, so the rule is tested in Node.
import type { ParseCounts } from './types'

/**
 * - `ok`: enough of the watch history was read to judge channels.
 * - `unreadable`: nothing was kept, or most entries had no channel or time. Every subscription
 *   would then look never watched, so the import screen warns instead of celebrating.
 */
export type ImportHealth = 'ok' | 'unreadable'

/** More than this share of entries in unknownChannel counts as unreadable. */
export const UNREADABLE_SHARE = 0.5

export function importHealth(result: {
  counts: Pick<ParseCounts, 'total' | 'kept' | 'unknownChannel'>
}): ImportHealth {
  const { total, kept, unknownChannel } = result.counts
  if (kept === 0) return 'unreadable'
  if (total > 0 && unknownChannel / total > UNREADABLE_SHARE) return 'unreadable'
  return 'ok'
}

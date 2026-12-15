/**
 * Pure decisions of the bulk-unsubscribe flow: whether the signed-in account looks like the one
 * the Takeout came from, and which ending a finished run gets. No DOM, no IndexedDB.
 */
import type { RunResult } from './unsub-queue'

export type AccountVerdict =
  /** Enough of the Takeout's subscriptions are in this account's list. */
  | 'match'
  /** Little overlap: almost certainly another Google account or channel. */
  | 'mismatch'
  /** This account subscribes to nothing at all. */
  | 'empty'

export interface AccountCheck {
  verdict: AccountVerdict
  /** Takeout subscriptions found in this account's list. */
  overlap: number
  /** Takeout subscriptions compared (the whole subscription CSV). */
  takeout: number
  /** Channels about to be unsubscribed that this account actually subscribes to. */
  targetsFound: number
  targets: number
}

/** Below this share of shared subscriptions the account is treated as another one. */
export const MATCH_RATIO = 0.3

/**
 * Compares the Takeout's subscription list with the signed-in account's.
 *
 * A wrong account is the one dangerous case: channels it does not subscribe to would be recorded
 * as "already unsubscribed" and locked. The overall overlap decides, not the targets alone:
 * unsubscribing by hand since the export empties the targets but leaves the kept channels.
 */
export function checkAccount(
  takeoutIds: Iterable<string>,
  subs: ReadonlySet<string>,
  targetIds: readonly string[],
): AccountCheck {
  const ids = new Set(takeoutIds)
  let overlap = 0
  for (const id of ids) if (subs.has(id)) overlap++
  const targetsFound = targetIds.filter((id) => subs.has(id)).length
  const base = { overlap, takeout: ids.size, targetsFound, targets: targetIds.length }
  if (subs.size === 0) return { verdict: 'empty', ...base }
  // A Takeout without a subscription list gives nothing to compare: fall back to the targets.
  const share =
    ids.size > 0
      ? overlap / Math.min(ids.size, subs.size)
      : targetIds.length > 0
        ? targetsFound / targetIds.length
        : 1
  const verdict = share < MATCH_RATIO ? 'mismatch' : 'match'
  return { verdict, ...base }
}

export type Ending =
  /** Everything asked for is unsubscribed. */
  | 'success'
  /** Some or all were not: the rest is handed over to the manual steps. */
  | 'sorry'
  /** The user pressed stop. */
  | 'stopped'

export interface EndingView {
  ending: Ending
  done: number
  /** Not unsubscribed by this run: failed plus never reached. */
  left: number
  /** Why some were left (drives the apology text and whether retrying makes sense). */
  reason: 'quota' | 'limit' | 'auth' | 'errors' | null
}

export function endingOf(r: RunResult): EndingView {
  const left = r.failed + r.remaining
  if (r.outcome === 'aborted') return { ending: 'stopped', done: r.done, left, reason: null }
  if (left === 0) return { ending: 'success', done: r.done, left: 0, reason: null }
  const reason =
    r.outcome === 'quota' || r.outcome === 'limit' || r.outcome === 'auth' ? r.outcome : 'errors'
  return { ending: 'sorry', done: r.done, left, reason }
}

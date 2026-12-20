/**
 * Pure decisions of the bulk-unsubscribe flow: whether the signed-in account looks like the one
 * the Takeout came from, and which ending a finished run gets. No DOM, no IndexedDB.
 */
import type { DecisionRecord } from './db'
import { countAuto } from './sift-plan'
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
  /** Takeout subscriptions without an unsub decision: the ones that should still be there. */
  kept: number
  /** Of those, the ones found in this account's list. */
  keptFound: number
  /** Channels about to be unsubscribed that this account actually subscribes to. */
  targetsFound: number
  targets: number
}

/** Below this share of the compared channels found the account is treated as another one. */
export const MATCH_RATIO = 0.3
/** At most this many found channels are required, however long the compared list is. */
export const MIN_FOUND = 10

/**
 * Enough of `of` channels were found: at least MATCH_RATIO of them, and at least half of them
 * up to MIN_FOUND (a handful of shared channels proves little on a short list).
 */
function enough(found: number, of: number): boolean {
  if (of === 0) return true
  return found / of >= MATCH_RATIO && found >= Math.min(MIN_FOUND, Math.ceil(of / 2))
}

/**
 * Compares the Takeout's subscription list with the signed-in account's.
 *
 * A wrong account is the one dangerous case: channels it does not subscribe to would be recorded
 * as "already unsubscribed" and locked. The comparison is measured on the Takeout's side, over
 * the channels without an unsub decision (`unsubIds`): those should still be subscribed, while
 * the targets may have been unsubscribed by hand since the export. Measuring on the account's
 * side would let a nearly empty account pass with one shared channel. When every exported
 * subscription is an unsub decision, the targets of this run are compared instead.
 */
export function checkAccount(
  takeoutIds: Iterable<string>,
  subs: ReadonlySet<string>,
  targetIds: readonly string[],
  unsubIds: Iterable<string> = targetIds,
): AccountCheck {
  const ids = new Set(takeoutIds)
  const unsub = new Set(unsubIds)
  for (const id of targetIds) unsub.add(id)
  let overlap = 0
  let kept = 0
  let keptFound = 0
  for (const id of ids) {
    const found = subs.has(id)
    if (found) overlap++
    if (unsub.has(id)) continue
    kept++
    if (found) keptFound++
  }
  const targetsFound = targetIds.filter((id) => subs.has(id)).length
  const base = {
    overlap,
    takeout: ids.size,
    kept,
    keptFound,
    targetsFound,
    targets: targetIds.length,
  }
  if (subs.size === 0) return { verdict: 'empty', ...base }
  const ok = kept > 0 ? enough(keptFound, kept) : enough(targetsFound, targetIds.length)
  return { verdict: ok ? 'match' : 'mismatch', ...base }
}

/**
 * Most of the targets are missing from the account's list. They would be recorded as already
 * unsubscribed without a request, so the confirm step warns before the run.
 */
export function mostlyMissing(c: AccountCheck): boolean {
  return c.targets > 0 && c.targetsFound * 2 < c.targets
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

export interface ConfirmSummary {
  /** Channels the run will unsubscribe from. */
  total: number
  /** Of those, put in by the sift plan (`auto: true`) instead of picked by hand. */
  auto: number
}

/** What the bulk-unsubscribe confirm step says about the channels it is about to run. */
export function confirmSummary(
  ids: readonly string[],
  decisions: ReadonlyMap<string, Pick<DecisionRecord, 'auto'>>,
): ConfirmSummary {
  return { total: ids.length, auto: countAuto(ids, decisions) }
}

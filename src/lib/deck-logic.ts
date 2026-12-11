import type { DecisionRecord } from './db'
import type { ChannelReport } from './types'

export interface DeckCounts {
  total: number
  keep: number
  unsub: number
  skip: number
  /** keep + unsub */
  decided: number
  /** Cards still in the queue, including skipped ones. */
  remaining: number
}

/**
 * Channel IDs still to show: undecided ones in `sorted` order first, then skipped ones,
 * oldest skip first.
 */
export function buildQueue(
  sorted: ChannelReport[],
  decisions: Map<string, DecisionRecord>,
): string[] {
  const undecided: string[] = []
  const skipped: { id: string; at: number; i: number }[] = []
  sorted.forEach((c, i) => {
    const d = decisions.get(c.channelId)
    if (!d) undecided.push(c.channelId)
    else if (d.decision === 'skip') skipped.push({ id: c.channelId, at: d.at, i })
  })
  skipped.sort((a, b) => a.at - b.at || a.i - b.i)
  return [...undecided, ...skipped.map((s) => s.id)]
}

export function countDecisions(total: number, decisions: Map<string, DecisionRecord>): DeckCounts {
  let keep = 0
  let unsub = 0
  let skip = 0
  for (const d of decisions.values()) {
    if (d.decision === 'keep') keep++
    else if (d.decision === 'unsub') unsub++
    else skip++
  }
  const decided = keep + unsub
  return { total, keep, unsub, skip, decided, remaining: Math.max(0, total - decided) }
}

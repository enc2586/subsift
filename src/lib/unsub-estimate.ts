/**
 * Estimates around a bulk-unsubscribe run: how many channels today's quota still covers and how
 * long the rest of a run will take. Pure: no DOM, no IndexedDB, no clock of its own.
 */
import { DELETE_COST } from './youtube-oauth'

/** subscriptions.list pages for `subs` subscriptions (50 a page, at least one call). */
export const listPages = (subs: number): number => Math.max(1, Math.ceil(subs / 50))

/** Units a run costs before its first delete: the list pages and the account check (1). */
export const setupUnits = (subs: number): number => listPages(subs) + 1

/** Channels one run can unsubscribe with `unitsLeft`, after listing `subs` subscriptions. */
export function channelsPossible(unitsLeft: number, subs: number): number {
  return Math.max(0, Math.floor((unitsLeft - setupUnits(subs)) / DELETE_COST))
}

/** Intervals the time estimate averages: recent pace, not the slow first request. */
const WINDOW = 10
/** Finished channels before a time is shown at all. */
export const ETA_MIN_SAMPLES = 2

/**
 * Seconds until a run ends: the recent pace per channel times the channels left, minus the time
 * already spent on the current one. `finishedAt` holds the time each channel finished, in order.
 * Null until ETA_MIN_SAMPLES channels are done.
 */
export function etaSeconds(
  startedAt: number,
  finishedAt: readonly number[],
  total: number,
  now: number,
): number | null {
  const done = finishedAt.length
  if (done < ETA_MIN_SAMPLES) return null
  const left = total - done
  if (left <= 0) return 0
  const marks = [startedAt, ...finishedAt]
  const from = Math.max(0, marks.length - 1 - WINDOW)
  const last = marks[marks.length - 1]
  const perItem = (last - marks[from]) / (marks.length - 1 - from)
  return Math.max(0, (left * perItem - Math.max(0, now - last)) / 1000)
}

export type EtaView =
  { kind: 'soon' } | { kind: 'seconds'; n: number } | { kind: 'time'; sec: number }

/** What to say: "곧" under 10 s, 10-second steps under a minute, then minutes (`l.duration`). */
export function etaView(sec: number): EtaView {
  if (sec < 10) return { kind: 'soon' }
  if (sec < 60) return { kind: 'seconds', n: Math.ceil(sec / 10) * 10 }
  return { kind: 'time', sec: Math.ceil(sec / 60) * 60 }
}

import type { DecisionRecord } from './db'
import type { ChannelReport, Suggestion } from './types'

/**
 * What happens to a suggestion group when the deck starts: decided up front as 구독 취소 or 유지,
 * or left in the deck to swipe one by one. Pure (no DOM, no IndexedDB).
 */
export type GroupAction = 'unsub' | 'sift' | 'keep'
export type SiftPlan = Record<Suggestion, GroupAction>
export type PlanPreset = 'recommended' | 'all' | 'custom'

/** Least watched to most watched: the order groups are listed in. */
export const PLAN_GROUPS: readonly Suggestion[] = [
  'never',
  'stale',
  'inactive',
  'rare',
  'neutral',
  'frequent',
]

/** Only the unclear middle is swiped; the clear ends are decided up front. */
export const RECOMMENDED_PLAN: Readonly<SiftPlan> = {
  never: 'unsub',
  stale: 'unsub',
  inactive: 'unsub',
  rare: 'sift',
  neutral: 'sift',
  frequent: 'keep',
}

/**
 * The recommendation for a history shorter than SHORT_HISTORY_DAYS: a channel not watched in a
 * few weeks of history is not one the user never watches, so 본 적 없음 / 오래 안 봄 go to the
 * deck instead of being unsubscribed up front.
 */
export const SHORT_HISTORY_PLAN: Readonly<SiftPlan> = {
  ...RECOMMENDED_PLAN,
  never: 'sift',
  stale: 'sift',
}

/** A history (first watch to the reference time) shorter than this many days is short. */
export const SHORT_HISTORY_DAYS = 365

const DAY = 86_400_000

/** Days the watch history covers, first watch to `now` (at least 1); 0 without any watch. */
export function historyDays(firstAt: number | null, now: number): number {
  if (firstAt === null) return 0
  return Math.max(1, Math.ceil((now - firstAt) / DAY))
}

/** The recommended plan for a history of `spanDays` days. */
export function planFor(spanDays: number): Readonly<SiftPlan> {
  return spanDays < SHORT_HISTORY_DAYS ? SHORT_HISTORY_PLAN : RECOMMENDED_PLAN
}

/** Every channel goes through the deck (the behaviour before plans existed). */
export const SIFT_ALL_PLAN: Readonly<SiftPlan> = {
  never: 'sift',
  stale: 'sift',
  inactive: 'sift',
  rare: 'sift',
  neutral: 'sift',
  frequent: 'sift',
}

const ACTIONS: readonly GroupAction[] = ['unsub', 'sift', 'keep']

const same = (a: SiftPlan, b: Readonly<SiftPlan>) => PLAN_GROUPS.every((g) => a[g] === b[g])

/**
 * The preset a plan matches, or 'custom'. Both recommendations count as 'recommended': a plan
 * saved with a short history is still "the recommendation" when a longer one is imported.
 */
export function presetOf(plan: SiftPlan): PlanPreset {
  if (same(plan, RECOMMENDED_PLAN) || same(plan, SHORT_HISTORY_PLAN)) return 'recommended'
  if (same(plan, SIFT_ALL_PLAN)) return 'all'
  return 'custom'
}

/** A stored plan as a full plan: missing or unknown values fall back to the recommendation. */
export function sanitizePlan(value: unknown): SiftPlan {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const out = { ...RECOMMENDED_PLAN }
  for (const g of PLAN_GROUPS) {
    const a = v[g]
    if (typeof a === 'string' && (ACTIONS as readonly string[]).includes(a)) {
      out[g] = a as GroupAction
    }
  }
  return out
}

export function groupChannels(channels: ChannelReport[]): Record<Suggestion, ChannelReport[]> {
  const out: Record<Suggestion, ChannelReport[]> = {
    never: [],
    stale: [],
    inactive: [],
    rare: [],
    neutral: [],
    frequent: [],
  }
  for (const c of channels) out[c.suggestion].push(c)
  return out
}

export interface PlanTotals {
  unsub: number
  sift: number
  keep: number
}

/**
 * How the subscriptions split under a plan. Channels that already have a keep/unsub decision
 * count where that decision puts them; skipped and undecided ones follow the plan.
 */
export function planTotals(
  channels: ChannelReport[],
  plan: SiftPlan,
  decisions: ReadonlyMap<string, DecisionRecord> = new Map(),
): PlanTotals {
  const out: PlanTotals = { unsub: 0, sift: 0, keep: 0 }
  for (const c of channels) {
    const d = decisions.get(c.channelId)?.decision
    if (d === 'keep' || d === 'unsub') out[d]++
    else out[plan[c.suggestion]]++
  }
  return out
}

/**
 * Decisions the plan makes up front: one record per channel in a group set to 구독 취소 or 유지
 * that has no decision yet (a skip counts as none). Existing decisions and channels in `locked`
 * (already unsubscribed on YouTube) are never touched. Records carry `auto: true`.
 */
export function planDecisions(
  channels: ChannelReport[],
  decisions: ReadonlyMap<string, DecisionRecord>,
  plan: SiftPlan,
  at: number,
  locked: ReadonlySet<string> = new Set(),
): DecisionRecord[] {
  const out: DecisionRecord[] = []
  for (const c of channels) {
    const action = plan[c.suggestion]
    if (action === 'sift' || locked.has(c.channelId)) continue
    const d = decisions.get(c.channelId)?.decision
    if (d === 'keep' || d === 'unsub') continue
    out.push({ channelId: c.channelId, decision: action, at, auto: true })
  }
  return out
}

/** How many of `ids` hold a decision the plan put in (`auto: true`) rather than a swipe. */
export function countAuto(
  ids: Iterable<string>,
  decisions: ReadonlyMap<string, Pick<DecisionRecord, 'auto'>>,
): number {
  let n = 0
  for (const id of ids) if (decisions.get(id)?.auto) n++
  return n
}

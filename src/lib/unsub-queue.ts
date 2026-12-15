/**
 * Persistent bulk-unsubscribe queue (IndexedDB `unsubQueue`, keyed by channelId).
 *
 * Rows: pending → done | failed. Every status change is written immediately, so closing the tab
 * mid-run loses nothing: pending rows stay pending and can be resumed with a new confirmed run.
 * The runner never starts on its own; the UI calls it only after the confirm dialog's 확인.
 *
 * Done rows use `error` as an informational note (e.g. '이미 구독 중이 아니에요'), since the stored
 * row shape has no separate note field.
 */
import { getDb } from './db'
import { activeI18n, KO } from './i18n/core'
import type { I18n } from './i18n/core'
import type { UnsubQueueItem } from './db'
import { deleteSubscription, YouTubeApiError } from './youtube-oauth'
import type { FetchFn } from './youtube-oauth'

/** Korean text of the "already unsubscribed" note; rows store it in the language of the run. */
export const NOTE_NOT_SUBSCRIBED = KO.t('unsub.notSubscribed')
const notSubscribed = () => activeI18n().t('unsub.notSubscribed')
export const MAX_ATTEMPTS = 3

export async function getQueue(): Promise<UnsubQueueItem[]> {
  const db = await getDb()
  return db.getAll('unsubQueue')
}

export async function getDoneChannelIds(): Promise<Set<string>> {
  const rows = await getQueue()
  return new Set(rows.filter((r) => r.status === 'done').map((r) => r.channelId))
}

async function putRow(row: UnsubQueueItem): Promise<void> {
  const db = await getDb()
  await db.put('unsubQueue', row)
}

/**
 * Syncs the queue with the current unsub decisions (`channelIds`, decision order):
 * adds a pending row for each channel without a row, and removes not-done rows whose channel is
 * no longer an unsub decision. Done and failed rows of current channels are left as they are
 * (failed rows are retried only through an explicit retry). Idempotent.
 */
export async function prepareQueue(channelIds: string[]): Promise<UnsubQueueItem[]> {
  const db = await getDb()
  const tx = db.transaction('unsubQueue', 'readwrite')
  const wanted = new Set(channelIds)
  const existing = new Map((await tx.store.getAll()).map((r) => [r.channelId, r]))
  const writes: Promise<unknown>[] = []
  for (const [id, row] of existing) {
    if (row.status !== 'done' && !wanted.has(id)) {
      writes.push(tx.store.delete(id))
      existing.delete(id)
    }
  }
  for (const id of channelIds) {
    if (existing.has(id)) continue
    const row: UnsubQueueItem = { channelId: id, status: 'pending' }
    existing.set(id, row)
    writes.push(tx.store.put(row))
  }
  await Promise.all([...writes, tx.done])
  return [...existing.values()]
}

/** Failed → pending for the given channels (call only after the user confirmed the retry). */
export async function resetFailed(channelIds: string[]): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('unsubQueue', 'readwrite')
  const writes: Promise<unknown>[] = []
  for (const id of channelIds) {
    writes.push(
      (async () => {
        const row = await tx.store.get(id)
        if (row?.status === 'failed') await tx.store.put({ ...row, status: 'pending' })
      })(),
    )
  }
  await Promise.all([...writes, tx.done])
}

export interface QueueCounts {
  pending: number
  done: number
  failed: number
  total: number
}

export function countQueue(rows: Iterable<UnsubQueueItem>): QueueCounts {
  const c: QueueCounts = { pending: 0, done: 0, failed: 0, total: 0 }
  for (const r of rows) {
    c[r.status]++
    c.total++
  }
  return c
}

/** Pending rows ordered like `order` (decision order); rows not in `order` go last. */
export function orderedIds(
  rows: Iterable<UnsubQueueItem>,
  order: string[],
  status: UnsubQueueItem['status'] = 'pending',
): string[] {
  const pos = new Map(order.map((id, i) => [id, i]))
  return [...rows]
    .filter((r) => r.status === status)
    .map((r) => r.channelId)
    .sort((a, b) => (pos.get(a) ?? Infinity) - (pos.get(b) ?? Infinity))
}

const PT_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The quota day of `ms` (YYYY-MM-DD): YouTube refills the daily quota at midnight Pacific time. */
export function quotaDay(ms: number): string {
  return PT_DAY.format(ms)
}

/** When the quota day after `now` begins (midnight Pacific time, on the hour in UTC). */
export function nextQuotaReset(now: number): number {
  const today = quotaDay(now)
  let lo = now
  let hi = now + 25 * 3600_000
  while (hi - lo > 60_000) {
    const mid = Math.floor((lo + hi) / 2)
    if (quotaDay(mid) === today) lo = mid
    else hi = mid
  }
  return Math.floor(hi / 3600_000) * 3600_000
}

export function quotaStopMessage(remaining: number, l: I18n = activeI18n()): string {
  return l.t('unsub.quotaStop', { n: remaining })
}

export const authStopMessage = (l: I18n = activeI18n()): string => l.t('unsub.authStop')

export type RunOutcome = 'completed' | 'quota' | 'auth' | 'aborted'

export interface RunResult {
  outcome: RunOutcome
  done: number
  failed: number
  /** Rows of this run that were not processed (still pending/failed as before). */
  remaining: number
  /** subscriptions.delete calls YouTube counted (each 50 units; quotaExceeded ones cost nothing). */
  calls: number
  message: string
}

export interface RunOptions {
  token: string
  /** channelId → subscriptionId from listMySubscriptions(). */
  subsMap: Map<string, string>
  /** Exactly the channels the user confirmed, in order. Done rows are skipped. */
  ids: string[]
  /** Called when a row starts (`working`) and after each persisted change (`saved`). */
  onProgress?: (row: UnsubQueueItem, phase: 'working' | 'saved') => void
  /** After each subscriptions.delete call that used quota (retries included). */
  onCall?: () => void
  /** Abort = cancel: stops after the current request. */
  signal?: AbortSignal
  fetchFn?: FetchFn
  /** First retry delay; doubles each time. */
  backoffMs?: number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve()
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, { once: true })
  })

function errorText(err: unknown): string {
  const { t } = activeI18n()
  if (err instanceof YouTubeApiError) {
    if (err.reason === 'rateLimitExceeded')
      return t('unsub.rateLimited', { status: String(err.status) })
    if (err.reason === 'backendError')
      return t('unsub.backendError', { status: String(err.status) })
    if (err.reason === 'networkError') return t('common.networkError')
    if (err.status === 403) return t('unsub.forbidden', { reason: String(err.apiReason ?? 403) })
    return err.message
  }
  return activeI18n().error(err)
}

/**
 * Runs `ids` sequentially. Transient errors are retried with exponential backoff (up to
 * MAX_ATTEMPTS attempts, then failed). 401 or quotaExceeded stop the run immediately and leave
 * the current and later rows untouched (pending). A channel missing from `subsMap`, or a 404,
 * counts as done with the note '이미 구독 중이 아니에요'.
 */
export async function runQueue(opts: RunOptions): Promise<RunResult> {
  const { token, subsMap, ids, onProgress, signal } = opts
  const sleep = opts.sleep ?? defaultSleep
  const backoff = opts.backoffMs ?? 1000
  const db = await getDb()
  let done = 0
  let failed = 0
  let processed = 0
  let calls = 0
  const counted = () => {
    calls++
    opts.onCall?.()
  }

  const save = async (row: UnsubQueueItem) => {
    await putRow(row)
    onProgress?.(row, 'saved')
  }
  const stop = (outcome: RunOutcome, message: string): RunResult => ({
    outcome,
    done,
    failed,
    remaining: ids.length - processed,
    calls,
    message,
  })

  for (const id of ids) {
    if (signal?.aborted) {
      return stop('aborted', activeI18n().t('unsub.aborted', { n: ids.length - processed }))
    }
    const row = await db.get('unsubQueue', id)
    if (!row || row.status === 'done') {
      processed++
      continue
    }
    onProgress?.(row, 'working')

    const subscriptionId = subsMap.get(id)
    if (!subscriptionId) {
      await save({
        channelId: id,
        status: 'done',
        error: notSubscribed(),
        updatedAt: Date.now(),
      })
      done++
      processed++
      continue
    }

    let attempt = 0
    for (;;) {
      attempt++
      try {
        await deleteSubscription(token, subscriptionId, opts.fetchFn)
        counted()
        await save({ channelId: id, subscriptionId, status: 'done', updatedAt: Date.now() })
        done++
        break
      } catch (err) {
        if (!(err instanceof YouTubeApiError)) throw err
        if (err.reason !== 'quotaExceeded' && err.reason !== 'networkError') counted()
        if (err.reason === 'subscriptionNotFound') {
          await save({
            channelId: id,
            subscriptionId,
            status: 'done',
            error: notSubscribed(),
            updatedAt: Date.now(),
          })
          done++
          break
        }
        if (err.reason === 'quotaExceeded') {
          return stop('quota', quotaStopMessage(ids.length - processed))
        }
        if (err.reason === 'authError') return stop('auth', authStopMessage())
        if (err.transient && attempt < MAX_ATTEMPTS) {
          await sleep(backoff * 2 ** (attempt - 1), signal)
          if (signal?.aborted) {
            return stop('aborted', activeI18n().t('unsub.aborted', { n: ids.length - processed }))
          }
          continue
        }
        const msg = errorText(err)
        await save({
          channelId: id,
          subscriptionId,
          status: 'failed',
          error: err.transient
            ? activeI18n().t('unsub.retriesFailed', { message: msg, n: MAX_ATTEMPTS })
            : msg,
          updatedAt: Date.now(),
        })
        failed++
        break
      }
    }
    processed++
  }
  return stop(
    'completed',
    failed > 0
      ? activeI18n().t('unsub.doneWithFailures', { done, failed })
      : activeI18n().t('unsub.done', { n: done }),
  )
}

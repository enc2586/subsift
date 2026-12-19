import { deleteDB, openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type { ChannelEnrichment, EnrichmentStatus, UploadedVideo } from './analysis'
import { DEFAULT_THRESHOLDS } from './stats'
import type { SortMode, Thresholds } from './stats'
import { RECOMMENDED_PLAN, sanitizePlan } from './sift-plan'
import type { SiftPlan } from './sift-plan'
import type { ChannelReport, ParseCounts, WatchEvent } from './types'
import { LocalizedError, msg } from './i18n/msg'
import { TAB_ID, announce, onTabMessage, ownsEntry } from './tab-sync'

export type Decision = 'keep' | 'unsub' | 'skip'
export interface DecisionRecord {
  channelId: string
  decision: Decision
  at: number
  /** Made up front by the sift plan (not swiped). Kept only on this device, not in exports. */
  auto?: true
}

export interface ImportMeta {
  importedAt: number
  counts: ParseCounts
  historyFormat: 'json' | 'html'
  sources: { history: string | null; subscriptions: string | null }
  now: number
  firstAt: number | null
  totalWatches365d: number
  subscriptionCount: number
  eventCount: number
  /**
   * Hosted app only: channel details looked up through the hosted server (cloud.ts), keyed by
   * channel ID. Video lengths from the same lookups go to `videoDurations`.
   */
  cloudChannels?: Record<string, ChannelEnrichment>
  /** State of the hosted lookups (cloud-sync.svelte.ts). */
  enrichment?: EnrichmentStatus
  /** stats.ts STATS_VERSION the channels were computed with (absent = 1). */
  statsVersion?: number
  /** Video length in seconds by video ID, from the hosted lookups (for 내 시청 통계). */
  videoDurations?: Record<string, number | null>
}

export interface Settings {
  /**
   * Unused since sign-in moved to the server (the server holds the OAuth client). Kept so older
   * stored settings keep their shape.
   */
  oauthClientId: string
  includeMusic: boolean
  thresholds: Thresholds
  sortMode: SortMode
  /** Order of the 'random' sort; a new value reshuffles. */
  shuffleSeed: number
  /** A short vibration when a card is decided (devices that support it). */
  haptics: boolean
  /** The deck's first-run swipe guide was dismissed (or a first decision was made). */
  onboarded: boolean
  /**
   * Channels opened on YouTube from the manual unsubscribe list ("열어 봤어요"). Only a hint: the
   * app cannot see YouTube; a bulk run still includes them and finds out for free.
   */
  manualDone: string[]
  /** What the deck does with each suggestion group when it starts (the last plan chosen). */
  siftPlan: SiftPlan
}

export const DEFAULT_SETTINGS: Settings = {
  oauthClientId: '',
  includeMusic: false,
  thresholds: { ...DEFAULT_THRESHOLDS },
  sortMode: 'suggestion',
  shuffleSeed: 0,
  haptics: true,
  onboarded: false,
  manualDone: [],
  siftPlan: { ...RECOMMENDED_PLAN },
}

export interface HistoryEntry {
  id?: number
  channelId: string
  prev: DecisionRecord | null
  /** null = the decision was removed (result screen "결정 취소"). */
  next: DecisionRecord | null
  /** tab-sync TAB_ID of the tab that wrote it (absent in entries from before tabs were recorded). */
  tab?: string
}

/** unsubQueue rows are written in M5. */
export interface UnsubQueueItem {
  channelId: string
  subscriptionId?: string
  status: 'pending' | 'done' | 'failed'
  error?: string
  /** Unix ms of the last attempt. */
  updatedAt?: number
}

/** Channel details from the hosted lookups, for the cards. Kept across re-imports. */
export interface ChannelInfo {
  channelId: string
  thumbnailUrl?: string
  subscriberCount?: number
  handle?: string
  /** Untrusted text: never render as HTML. */
  description?: string
  /** Newest uploads, newest first. */
  recentUploads?: UploadedVideo[]
  /** False when the API returned no item (channel deleted/terminated). */
  found: boolean
  fetchedAt: number
}

const DB_NAME = 'subsift'
const DB_VERSION = 2
const EVENT_CHUNK = 5000
const META_KEY = 'import'
const SETTINGS_KEY = 'settings'

interface SubsiftDB extends DBSchema {
  channels: { key: string; value: ChannelReport }
  /** Each record is a chunk of up to EVENT_CHUNK events, in import order. */
  events: { key: number; value: WatchEvent[] }
  decisions: { key: string; value: DecisionRecord }
  history: { key: number; value: HistoryEntry }
  unsubQueue: { key: string; value: UnsubQueueItem }
  settings: { key: string; value: Settings }
  meta: { key: string; value: ImportMeta }
  channelInfo: { key: string; value: ChannelInfo }
}

export type { SubsiftDB }

let dbPromise: Promise<IDBPDatabase<SubsiftDB>> | null = null

/**
 * The database was deleted ("모두 삭제", here or in another tab). Opening it again would create an
 * empty one that a write from a screen still open (or another tab) fills with leftovers, and a
 * later import would keep those decisions. So getDb() refuses until reopenDb() (a new import) or
 * the page reloads.
 */
let closedByClear = false
let followingTabs = false

function markCleared(): Promise<void> {
  closedByClear = true
  return closeDb()
}

/** Allows getDb() to open (and create) the database again after a delete. A new import calls it. */
export function reopenDb(): void {
  closedByClear = false
}

/**
 * Shared connection. Other modules (channel info cache, M5 unsubscribe queue) use it directly.
 * Rejects after the database was deleted, until reopenDb().
 */
export function getDb(): Promise<IDBPDatabase<SubsiftDB>> {
  if (!followingTabs) {
    followingTabs = true
    onTabMessage((action) => {
      if (action === 'cleared') void markCleared()
    })
  }
  if (closedByClear) return Promise.reject(new LocalizedError(msg('app.dataCleared')))
  dbPromise ??= openDB<SubsiftDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('channels', { keyPath: 'channelId' })
        db.createObjectStore('events', { autoIncrement: true })
        db.createObjectStore('decisions', { keyPath: 'channelId' })
        db.createObjectStore('history', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('unsubQueue', { keyPath: 'channelId' })
        db.createObjectStore('settings')
        db.createObjectStore('meta')
      }
      if (oldVersion < 2) {
        db.createObjectStore('channelInfo', { keyPath: 'channelId' })
      }
    },
    blocking(_current, next) {
      // Another tab wants to upgrade or (next null) delete: release our connection. After a
      // delete, stay closed (see closedByClear).
      void (next === null ? markCleared() : closeDb())
    },
    terminated() {
      dbPromise = null
    },
  })
  return dbPromise
}

async function closeDb(): Promise<void> {
  const p = dbPromise
  dbPromise = null
  if (p) (await p).close()
}

export async function saveImport(
  channels: ChannelReport[],
  events: WatchEvent[],
  meta: ImportMeta,
): Promise<void> {
  // A new import is the deliberate way back after "모두 삭제".
  reopenDb()
  const db = await getDb()
  const tx = db.transaction(['channels', 'events', 'decisions', 'history', 'meta'], 'readwrite')
  const present = new Set(channels.map((c) => c.channelId))

  const channelStore = tx.objectStore('channels')
  const eventStore = tx.objectStore('events')
  const writes: Promise<unknown>[] = [channelStore.clear(), eventStore.clear()]
  for (const c of channels) writes.push(channelStore.put(c))
  for (let i = 0; i < events.length; i += EVENT_CHUNK) {
    writes.push(eventStore.add(events.slice(i, i + EVENT_CHUNK)))
  }
  writes.push(tx.objectStore('meta').put(meta, META_KEY))

  for (const store of [tx.objectStore('decisions'), tx.objectStore('history')] as const) {
    writes.push(
      (async () => {
        let cursor = await store.openCursor()
        while (cursor) {
          if (!present.has(cursor.value.channelId)) await cursor.delete()
          cursor = await cursor.continue()
        }
      })(),
    )
  }

  await Promise.all([...writes, tx.done])
  announce('imported')
}

export async function loadImport(): Promise<{
  channels: ChannelReport[]
  meta: ImportMeta
} | null> {
  const db = await getDb()
  const meta = await db.get('meta', META_KEY)
  if (!meta) return null
  const channels = await db.getAll('channels')
  return { channels, meta }
}

/** Replaces the import meta only (channels, events and decisions are untouched). */
export async function putMeta(meta: ImportMeta): Promise<void> {
  const db = await getDb()
  await db.put('meta', meta, META_KEY)
}

export async function loadEvents(): Promise<WatchEvent[]> {
  const db = await getDb()
  const chunks = await db.getAll('events')
  return chunks.flat()
}

export async function getDecisions(): Promise<Map<string, DecisionRecord>> {
  const db = await getDb()
  const all = await db.getAll('decisions')
  return new Map(all.map((r) => [r.channelId, r]))
}

export async function putDecision(r: DecisionRecord): Promise<void> {
  const db = await getDb()
  await db.put('decisions', r)
}

export async function deleteDecision(channelId: string): Promise<void> {
  const db = await getDb()
  await db.delete('decisions', channelId)
}

/**
 * Writes decisions in one transaction; `replace` removes all existing ones first, `dropHistory`
 * empties the undo history in the same transaction. All or nothing. Channels unsubscribed on
 * YouTube (maybe by another tab) keep their decision: their records are skipped, and `replace`
 * leaves them. Resolves to the number of records skipped.
 */
export async function putDecisions(
  records: DecisionRecord[],
  replace: boolean,
  dropHistory = false,
): Promise<number> {
  const db = await getDb()
  const tx = db.transaction(['decisions', 'history', 'unsubQueue'], 'readwrite')
  const store = tx.objectStore('decisions')
  let skipped = 0
  await settle(tx.done, async () => {
    const done = await doneIn(tx.objectStore('unsubQueue'))
    if (replace) {
      for (const id of await store.getAllKeys()) if (!done.has(id)) await store.delete(id)
    }
    if (dropHistory) await tx.objectStore('history').clear()
    const writes = records.filter((r) => !done.has(r.channelId))
    skipped = records.length - writes.length
    await Promise.all(writes.map((r) => store.put(r)))
  })
  announce('decisions-changed')
  return skipped
}

/** Channels unsubscribed on YouTube (queue rows 'done'), read inside a transaction. */
async function doneIn(queue: { getAll(): Promise<UnsubQueueItem[]> }): Promise<Set<string>> {
  return new Set((await queue.getAll()).filter((r) => r.status === 'done').map((r) => r.channelId))
}

/** Same stored decision (null = none). */
function sameRecord(a: DecisionRecord | null, b: DecisionRecord | null): boolean {
  if (!a || !b) return a === b
  return a.decision === b.decision && a.at === b.at && !!a.auto === !!b.auto
}

/**
 * Waits for a transaction's writes and for the transaction itself. A write that fails aborts the
 * transaction (nothing in it is kept) and its error is the one thrown; tx.done is always awaited
 * so its own rejection is never left unhandled.
 */
async function settle(done: Promise<void>, writes: () => Promise<unknown>): Promise<void> {
  await Promise.all([writes(), done])
}

/**
 * Sets (or with `next` null removes) one decision and adds its undo history entry (stamped with
 * this tab's id), in one transaction: both are kept or neither is. Nothing is written for a
 * channel already unsubscribed on YouTube (maybe by another tab this tab has not heard from):
 * resolves to false then.
 */
export async function recordDecision(
  channelId: string,
  next: DecisionRecord | null,
  entry: Omit<HistoryEntry, 'id' | 'tab'>,
): Promise<boolean> {
  const db = await getDb()
  const tx = db.transaction(['decisions', 'history', 'unsubQueue'], 'readwrite')
  let written = false
  await settle(tx.done, async () => {
    if ((await tx.objectStore('unsubQueue').get(channelId))?.status === 'done') return
    const decisions = tx.objectStore('decisions')
    if (next) await decisions.put(next)
    else await decisions.delete(channelId)
    await tx.objectStore('history').add({ ...entry, tab: TAB_ID })
    written = true
  })
  if (written) announce('decisions-changed')
  return written
}

/**
 * Undoes this tab's most recent history entry: removes it and restores the decision it replaced,
 * in one transaction. Entries another open tab wrote are left to that tab (tab-sync ownsEntry;
 * `live` is liveTabs()). Entries that cannot be undone are removed without being undone (counted
 * in `discarded`) and the next older one is undone instead: those about channels unsubscribed on
 * YouTube (`locked`, or a 'done' queue row), and those whose decision was changed since (by
 * another tab). `entry` is null when none was left.
 */
export async function undoLast(
  locked: (channelId: string) => boolean,
  live: ReadonlySet<string> | null = null,
): Promise<{ entry: HistoryEntry | null; discarded: number }> {
  const db = await getDb()
  const tx = db.transaction(['decisions', 'history', 'unsubQueue'], 'readwrite')
  let entry: HistoryEntry | null = null
  let discarded = 0
  await settle(tx.done, async () => {
    const decisions = tx.objectStore('decisions')
    const done = await doneIn(tx.objectStore('unsubQueue'))
    let cursor = await tx.objectStore('history').openCursor(null, 'prev')
    while (cursor) {
      const e = cursor.value
      if (ownsEntry(e.tab, TAB_ID, live)) {
        await cursor.delete()
        const current = (await decisions.get(e.channelId)) ?? null
        if (!locked(e.channelId) && !done.has(e.channelId) && sameRecord(current, e.next)) {
          if (e.prev) await decisions.put(e.prev)
          else await decisions.delete(e.channelId)
          entry = e
          return
        }
        discarded++
      }
      cursor = await cursor.continue()
    }
  })
  if (entry || discarded > 0) announce('decisions-changed')
  return { entry, discarded }
}

/** Rewrites the channels store only (events and decisions are untouched). */
export async function putChannels(channels: ChannelReport[]): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('channels', 'readwrite')
  await Promise.all([...channels.map((c) => tx.store.put(c)), tx.done])
}

export async function pushHistory(e: HistoryEntry): Promise<void> {
  const db = await getDb()
  const rest = { ...e }
  delete rest.id
  await db.add('history', rest)
}

/** Removes and returns the most recent history entry (LIFO). */
export async function popHistory(): Promise<HistoryEntry | null> {
  const db = await getDb()
  const tx = db.transaction('history', 'readwrite')
  const cursor = await tx.store.openCursor(null, 'prev')
  const entry = cursor ? cursor.value : null
  if (cursor) await cursor.delete()
  await tx.done
  return entry
}

export async function historySize(): Promise<number> {
  const db = await getDb()
  return db.count('history')
}

/** History entries this tab may undo (see undoLast; `live` is liveTabs()). */
export async function undoableCount(live: ReadonlySet<string> | null): Promise<number> {
  const db = await getDb()
  let n = 0
  let cursor = await db.transaction('history').store.openCursor()
  while (cursor) {
    if (ownsEntry(cursor.value.tab, TAB_ID, live)) n++
    cursor = await cursor.continue()
  }
  return n
}

export async function getSettings(): Promise<Settings> {
  const db = await getDb()
  const s: Partial<Settings> & { apiKey?: unknown } = {
    ...(await db.get('settings', SETTINGS_KEY)),
  }
  // Older versions stored a YouTube API key here; it is dropped on the next save.
  delete s.apiKey
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...s.thresholds },
    siftPlan: sanitizePlan(s.siftPlan),
  }
}

export async function putSettings(s: Settings): Promise<void> {
  const db = await getDb()
  await db.put('settings', s, SETTINGS_KEY)
}

/**
 * Deletes the whole database, and keeps it from being created again until a new import (see
 * closedByClear). Other tabs close their connection (blocking) and hear 'cleared'.
 */
export async function clearAll(): Promise<void> {
  await markCleared()
  await deleteDB(DB_NAME)
  announce('cleared')
}

// SQLite cache of public YouTube data and the quota ledger. No client data is ever stored here.
import { DatabaseSync } from 'node:sqlite'
import type { CachedChannel } from './channel-cache.ts'

export interface VideoRow {
  /** Seconds; null = the API has no such video. */
  d: number | null
  /** Fetch time, Unix ms. */
  at: number
}

export interface Store {
  getChannel(id: string): CachedChannel | undefined
  putChannel(id: string, channel: CachedChannel): void
  getVideo(id: string): VideoRow | undefined
  putVideo(id: string, row: VideoRow): void
  /** Quota units spent on a Pacific day (YYYY-MM-DD). */
  units(day: string): number
  addUnits(day: string, n: number): void
  /** Marks the day as used up to `limit` (YouTube says the quota is gone). */
  exhaust(day: string, limit: number): void
  /** Units the app reported for bulk unsubscribe on a day, and whether the project ran out. */
  unsubUnits(day: string): { units: number; out: boolean }
  addUnsubUnits(day: string, n: number): void
  /** YouTube said the project's quota is gone for the day (seen by a lookup or a run). */
  markOut(day: string): void
  /** Deletes data fetched before `before` and ledger rows of days before `beforeDay`. */
  purge(before: number, beforeDay: string): void
  close(): void
}

/** `file` may be ':memory:'. */
export function openStore(file: string): Store {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY, json TEXT NOT NULL, fetched_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY, duration INTEGER, fetched_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS quota (
      day TEXT PRIMARY KEY, units INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS unsub_quota (
      day TEXT PRIMARY KEY, units INTEGER NOT NULL, out INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS channels_age ON channels (fetched_at);
    CREATE INDEX IF NOT EXISTS videos_age ON videos (fetched_at);
  `)

  const getChannel = db.prepare('SELECT json FROM channels WHERE id = ?')
  const putChannel = db.prepare(
    'INSERT INTO channels (id, json, fetched_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT (id) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at',
  )
  const getVideo = db.prepare('SELECT duration, fetched_at FROM videos WHERE id = ?')
  const putVideo = db.prepare(
    'INSERT INTO videos (id, duration, fetched_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT (id) DO UPDATE SET duration = excluded.duration, fetched_at = excluded.fetched_at',
  )
  const getUnits = db.prepare('SELECT units FROM quota WHERE day = ?')
  const addUnits = db.prepare(
    'INSERT INTO quota (day, units) VALUES (?, ?) ' +
      'ON CONFLICT (day) DO UPDATE SET units = units + excluded.units',
  )
  const exhaust = db.prepare(
    'INSERT INTO quota (day, units) VALUES (?, ?) ' +
      'ON CONFLICT (day) DO UPDATE SET units = max(units, excluded.units)',
  )
  const getUnsub = db.prepare('SELECT units, out FROM unsub_quota WHERE day = ?')
  const addUnsub = db.prepare(
    'INSERT INTO unsub_quota (day, units) VALUES (?, ?) ' +
      'ON CONFLICT (day) DO UPDATE SET units = units + excluded.units',
  )
  const markOut = db.prepare(
    'INSERT INTO unsub_quota (day, units, out) VALUES (?, 0, 1) ' +
      'ON CONFLICT (day) DO UPDATE SET out = 1',
  )
  const purgeUnsub = db.prepare('DELETE FROM unsub_quota WHERE day < ?')
  const purgeChannels = db.prepare('DELETE FROM channels WHERE fetched_at < ?')
  const purgeVideos = db.prepare('DELETE FROM videos WHERE fetched_at < ?')
  const purgeQuota = db.prepare('DELETE FROM quota WHERE day < ?')

  return {
    getChannel(id) {
      const row = getChannel.get(id) as { json: string } | undefined
      if (!row) return undefined
      try {
        return JSON.parse(row.json) as CachedChannel
      } catch {
        return undefined // corrupt row: fetch again
      }
    },
    putChannel(id, channel) {
      putChannel.run(id, JSON.stringify(channel), channel.fetchedAt)
    },
    getVideo(id) {
      const row = getVideo.get(id) as { duration: number | null; fetched_at: number } | undefined
      return row ? { d: row.duration, at: row.fetched_at } : undefined
    },
    putVideo(id, row) {
      putVideo.run(id, row.d, row.at)
    },
    units(day) {
      return (getUnits.get(day) as { units: number } | undefined)?.units ?? 0
    },
    addUnits(day, n) {
      addUnits.run(day, n)
    },
    exhaust(day, limit) {
      exhaust.run(day, limit)
    },
    unsubUnits(day) {
      const row = getUnsub.get(day) as { units: number; out: number } | undefined
      return { units: row?.units ?? 0, out: !!row?.out }
    },
    addUnsubUnits(day, n) {
      addUnsub.run(day, n)
    },
    markOut(day) {
      markOut.run(day)
    },
    purge(before, beforeDay) {
      purgeChannels.run(before)
      purgeVideos.run(before)
      purgeQuota.run(beforeDay)
      purgeUnsub.run(beforeDay)
    },
    close() {
      db.close()
    },
  }
}

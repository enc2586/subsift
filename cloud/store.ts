// SQLite cache of public YouTube data and the quota ledgers. No client data is stored here: the
// per-account unsubscribe count is keyed by an HMAC of the account's channel id, kept for a day.
import { randomBytes } from 'node:crypto'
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
  /** Unsubscribe calls an account (opaque key) made on a day. */
  accountDeletes(day: string, account: string): number
  /** Adds `n` (may be negative: a refund) to an account's count for the day. */
  addAccountDeletes(day: string, account: string, n: number): void
  /** Deletes account counts of days before `beforeDay`. */
  purgeAccounts(beforeDay: string): void
  /** A random 32-byte secret made once per database (e.g. the account key's HMAC key). */
  secret(name: string): Buffer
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
    CREATE TABLE IF NOT EXISTS unsub_accounts (
      day TEXT NOT NULL, account TEXT NOT NULL, deletes INTEGER NOT NULL,
      PRIMARY KEY (day, account)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS secrets (
      name TEXT PRIMARY KEY, value BLOB NOT NULL
    ) WITHOUT ROWID;
    -- An earlier build queued test-user emails here; none are kept now.
    DROP TABLE IF EXISTS tester_tickets;
    DROP TABLE IF EXISTS testers;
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
  const getAccount = db.prepare('SELECT deletes FROM unsub_accounts WHERE day = ? AND account = ?')
  const addAccount = db.prepare(
    'INSERT INTO unsub_accounts (day, account, deletes) VALUES (?1, ?2, max(0, ?3)) ' +
      'ON CONFLICT (day, account) DO UPDATE SET deletes = max(0, deletes + ?3)',
  )
  const purgeAccounts = db.prepare('DELETE FROM unsub_accounts WHERE day < ?')
  const getSecret = db.prepare('SELECT value FROM secrets WHERE name = ?')
  const putSecret = db.prepare('INSERT OR IGNORE INTO secrets (name, value) VALUES (?, ?)')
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
    accountDeletes(day, account) {
      return (getAccount.get(day, account) as { deletes: number } | undefined)?.deletes ?? 0
    },
    addAccountDeletes(day, account, n) {
      addAccount.run(day, account, n)
    },
    purgeAccounts(beforeDay) {
      purgeAccounts.run(beforeDay)
    },
    secret(name) {
      putSecret.run(name, randomBytes(32))
      const row = getSecret.get(name) as { value: Uint8Array }
      return Buffer.from(row.value)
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

// What the hosted server stores per channel, and the quota day it counts in.
import type { ChannelEnrichment } from '../src/lib/analysis.ts'

export const CHANNEL_TTL_MS = 7 * 86400_000
export const NULL_VIDEO_TTL_MS = 30 * 86400_000

/**
 * Bumped when channels.list starts storing new fields, so older cache entries are re-listed.
 * 2: handle, description.
 */
export const CHANNEL_SCHEMA = 2

export type CachedChannel = ChannelEnrichment & {
  /** CHANNEL_SCHEMA of the channels.list data. */
  v?: number
  /** Time of the uploads playlist fetch. */
  uploadsAt?: number
  /** Time of the videos.list call for recentUploads (views, durations). */
  statsAt?: number
}

/** Cache entry → the public part (drops bookkeeping fields). */
export function toEnrichment(c: CachedChannel): ChannelEnrichment {
  const out: CachedChannel = { ...c }
  delete out.v
  delete out.uploadsAt
  delete out.statsAt
  // uploads90d/365d are counted relative to the uploads fetch time
  out.fetchedAt = c.uploadsAt ?? c.fetchedAt
  return out
}

const pacificFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The quota day (YYYY-MM-DD in America/Los_Angeles) that `ms` falls in. */
export function pacificDay(ms: number): string {
  return pacificFmt.format(new Date(ms))
}

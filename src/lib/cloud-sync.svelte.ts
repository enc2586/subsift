import type { ChannelEnrichment } from './analysis'
import { enrichmentToInfo } from './channel-info'
import { channelInfo } from './channel-info.svelte'
import { channelComplete, cloudErrorMessage, planLookups, runLookups } from './cloud'
import type { EnrichProgress, FetchFn } from './cloud'
import { getSettings, loadEvents, loadImport, putChannels, putMeta } from './db'
import { computeStats, STATS_VERSION } from './stats'
import type { Subscription } from './types'
import { msg } from './i18n/msg'
import type { Msg } from './i18n/msg'

/**
 * Hosted mode: fills in channel details and video lengths after a Takeout import, in the
 * background, then recomputes the stats with them. Resumes on the next visit when the server's
 * quota ran out. Only IDs leave the device (see cloud-api.ts).
 */
class CloudSync {
  running = $state(false)
  progress = $state.raw<EnrichProgress | null>(null)
  /** Korean status line ('' when fine). */
  status = $state<Msg | ''>('')
  #abort: AbortController | null = null

  /** 0..100 over both phases (channels count for a third). */
  get percent(): number | null {
    const p = this.progress
    if (!p || p.total === 0) return null
    const f = p.done / p.total
    return Math.round((p.phase === 'channels' ? f / 3 : 1 / 3 + (2 / 3) * f) * 100)
  }

  stop(): void {
    this.#abort?.abort()
    this.#abort = null
    this.running = false
  }

  /**
   * Runs one pass. Returns true when the stored stats changed (the caller reloads the deck).
   * `onChannels` fires after thumbnails of a batch were stored.
   */
  async run(fetchFn: FetchFn = fetch): Promise<boolean> {
    if (this.running) return false
    this.running = true
    this.status = ''
    this.progress = null
    const abort = (this.#abort = new AbortController())
    try {
      const imp = await loadImport()
      if (!imp || abort.signal.aborted) return false
      const cache = {
        channels: { ...imp.meta.cloudChannels },
        durations: { ...imp.meta.videoDurations },
      }
      const ids = imp.channels.map((c) => c.channelId)
      // Every video was looked up already (lengths never expire, and a new import writes new
      // meta): only stale channels can be due, and finding them needs no events. Spares reading
      // and sorting the whole history on each app start.
      if (imp.meta.enrichment?.complete && planLookups(ids, [], cache).channels.length === 0) {
        return false
      }
      const events = await loadEvents()
      if (abort.signal.aborted) return false
      const plan = planLookups(ids, events, cache)
      if (plan.channels.length === 0 && plan.videos.length === 0) {
        return false
      }
      const r = await runLookups(plan, {
        fetchFn,
        signal: abort.signal,
        onProgress: (p) => (this.progress = p),
        onChannels: (batch) =>
          channelInfo.put(Object.entries(batch).map(([id, e]) => enrichmentToInfo(id, e))),
      })
      if (abort.signal.aborted) return false
      if (r.error) this.status = cloudErrorMessage(r.error)
      const got = Object.keys(r.channels).length + Object.keys(r.durations).length
      if (got === 0) return false

      const channels: Record<string, ChannelEnrichment> = { ...cache.channels, ...r.channels }
      const durations = { ...cache.durations, ...r.durations }
      const subs: Subscription[] = imp.channels.map((c) => ({
        channelId: c.channelId,
        url: c.url,
        title: c.title,
      }))
      const settings = await getSettings()
      if (abort.signal.aborted) return false
      const asOf = Math.max(0, ...Object.values(channels).map((c) => c.fetchedAt))
      const stats = computeStats(events, subs, {
        thresholds: settings.thresholds,
        tzOffsetMinutes: -new Date().getTimezoneOffset(),
        enrichment: { videoDurations: durations, channels, asOf },
      })
      const pendingChannels = ids.filter((id) => !channelComplete(channels[id])).length
      // A new file may have been imported while the lookups ran: never write over it.
      const current = await loadImport()
      if (abort.signal.aborted || current?.meta.importedAt !== imp.meta.importedAt) return false
      await putChannels(stats.channels)
      await putMeta({
        ...imp.meta,
        statsVersion: STATS_VERSION,
        totalWatches365d: stats.totalWatches365d,
        cloudChannels: channels,
        videoDurations: durations,
        enrichment: {
          enabled: true,
          complete: pendingChannels === 0 && r.pendingVideos === 0,
          pendingChannels,
          pendingVideos: r.pendingVideos,
          unitsUsedToday: 0,
          ...(r.error ? { error: this.status } : {}),
        },
      })
      return true
    } catch {
      if (!abort.signal.aborted) this.status = msg('cloud.saveFailed')
      return false
    } finally {
      if (this.#abort === abort) {
        this.#abort = null
        this.running = false
      }
    }
  }
}

export const cloudSync = new CloudSync()

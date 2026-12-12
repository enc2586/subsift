import { ANALYSIS_VERSION, API_PATHS } from './analysis'
import type { Analysis, ServerConfig, ServerStatus } from './analysis'
import { getDb, getSettings, putSettings, saveImport } from './db'
import type { ChannelInfo, ImportMeta, Settings } from './db'
import { computeStats, STATS_VERSION } from './stats'

export type FetchFn = typeof fetch

const STATUS_TIMEOUT_MS = 3000

/** GETs JSON from the local server; null on any failure or when the answer is not JSON. */
async function getJson(
  path: string,
  fetchFn: FetchFn,
  timeoutMs: number | null,
): Promise<unknown | null> {
  const ctl = new AbortController()
  const timer = timeoutMs === null ? undefined : setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetchFn(path, { signal: ctl.signal, cache: 'no-store' })
    if (!res.ok) return null
    // The Vite dev server (and static hosts) answer unknown paths with index.html.
    if (!/json/i.test(res.headers.get('content-type') ?? '')) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** The local analysis server's status, or null when there is none (static hosting etc.). */
export async function getServerStatus(fetchFn: FetchFn = fetch): Promise<ServerStatus | null> {
  const j = await getJson(API_PATHS.status, fetchFn, STATUS_TIMEOUT_MS)
  if (!isObj(j) || j.version !== ANALYSIS_VERSION || typeof j.state !== 'string') return null
  return j as unknown as ServerStatus
}

export async function getServerConfig(fetchFn: FetchFn = fetch): Promise<ServerConfig | null> {
  const j = await getJson(API_PATHS.config, fetchFn, STATUS_TIMEOUT_MS)
  if (!isObj(j) || typeof j.oauthClientId !== 'string') return null
  return { oauthClientId: j.oauthClientId, hasApiKey: j.hasApiKey === true }
}

/** The full analysis (can be large); null when missing or malformed. */
export async function fetchAnalysis(fetchFn: FetchFn = fetch): Promise<Analysis | null> {
  const j = await getJson(API_PATHS.analysis, fetchFn, null)
  if (
    !isObj(j) ||
    j.version !== ANALYSIS_VERSION ||
    typeof j.id !== 'string' ||
    typeof j.generatedAt !== 'number' ||
    !Array.isArray(j.subscriptions) ||
    !Array.isArray(j.events) ||
    !isObj(j.channels) ||
    !isObj(j.videoDurations) ||
    !isObj(j.enrichment) ||
    !isObj(j.source)
  ) {
    return null
  }
  return j as unknown as Analysis
}

/**
 * Takes the OAuth client ID from the server's config. The server is the source of truth (the
 * settings screen hides the field in server mode), so a set value replaces the stored one.
 */
export async function applyServerConfig(config: ServerConfig | null | undefined): Promise<boolean> {
  const id = config?.oauthClientId.trim()
  if (!id) return false
  const s = await getSettings()
  if (s.oauthClientId.trim() === id) return false
  await putSettings({ ...s, oauthClientId: id })
  return true
}

/** Computes the stats for a server analysis and replaces the stored import (decisions stay). */
export async function importAnalysis(
  analysis: Analysis,
  settings: Pick<Settings, 'thresholds'>,
  config?: ServerConfig | null,
  tzOffsetMinutes: number = -new Date().getTimezoneOffset(),
): Promise<ImportMeta> {
  const stats = computeStats(analysis.events, analysis.subscriptions, {
    thresholds: settings.thresholds,
    tzOffsetMinutes,
    enrichment: {
      videoDurations: analysis.videoDurations,
      channels: analysis.channels,
      asOf: analysis.generatedAt,
    },
  })
  const meta: ImportMeta = {
    importedAt: Date.now(),
    statsVersion: STATS_VERSION,
    counts: analysis.counts,
    historyFormat: analysis.historyFormat,
    sources: analysis.sources,
    now: stats.now,
    firstAt: stats.firstAt,
    totalWatches365d: stats.totalWatches365d,
    subscriptionCount: stats.channels.length,
    eventCount: analysis.events.length,
    origin: 'server',
    analysisId: analysis.id,
    analysisGeneratedAt: analysis.generatedAt,
    analysisSource: analysis.source.name,
    enrichment: analysis.enrichment,
    videoDurations: analysis.videoDurations,
  }
  await saveImport(stats.channels, analysis.events, meta)

  const infos: ChannelInfo[] = []
  for (const [channelId, e] of Object.entries(analysis.channels)) {
    infos.push({
      channelId,
      found: e.found,
      fetchedAt: e.fetchedAt,
      ...(e.thumbnailUrl ? { thumbnailUrl: e.thumbnailUrl } : {}),
      ...(e.subscriberCount !== undefined ? { subscriberCount: e.subscriberCount } : {}),
      ...(e.handle ? { handle: e.handle } : {}),
      ...(e.description ? { description: e.description } : {}),
      ...(e.recentUploads ? { recentUploads: e.recentUploads } : {}),
    })
  }
  if (infos.length > 0) {
    const db = await getDb()
    const tx = db.transaction('channelInfo', 'readwrite')
    await Promise.all([...infos.map((i) => tx.store.put(i)), tx.done])
  }
  await applyServerConfig(config)
  return meta
}

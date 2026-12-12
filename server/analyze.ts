// Takeout discovery, parsing, enrichment merge and the analysis file (private/out/analysis.json.gz).
import { createHash } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { ANALYSIS_VERSION, PARSER_REVISION } from '../src/lib/analysis.ts'
import type { Analysis, ChannelEnrichment, EnrichmentStatus } from '../src/lib/analysis.ts'
import { parseInputs } from '../src/lib/parse-files.ts'
import type { InputSource, Progress } from '../src/lib/parse-files.ts'
import type { Config, Paths } from './config.ts'
import {
  loadCache,
  pacificDay,
  pendingWork,
  runEnrichment,
  toEnrichment,
  unitsToday,
  writeFileAtomic,
} from './enrich.ts'
import type { EnrichProgress, YtCache } from './enrich.ts'
import type { FetchFn } from './youtube.ts'
// Loads the Korean catalog, so `LocalizedError.message` in status text and logs reads Korean.
import '../src/lib/i18n/core.ts'

const gunzipAsync = promisify(gunzip)
const gzipAsync = promisify(gzip)

export interface Ctx {
  config: Config
  paths: Paths
  fetch?: FetchFn
  now?: () => number
  /** Counts and sizes only, never titles or names from the data. */
  log?: (line: string) => void
}

export interface InputFile {
  path: string
  name: string
  size: number
  mtimeMs: number
}

export interface Found {
  kind: 'archive' | 'loose'
  files: InputFile[]
}

const ARCHIVE_RE = /\.(zip|tgz|tar|gz)$/i
const LOOSE_RE = /\.(json|html?|csv)$/i
const PARTIAL_RE = /\.(crdownload|part|partial|download|tmp)$/i
/** takeout-20261211T000000Z-001.zip → group prefix "takeout-20261211T000000Z", ext ".zip" */
const SPLIT_RE = /^(.*)-\d{3}(\.[^.]+|\.tar\.gz)$/i

export const MSG_NO_TAKEOUT =
  '받은편지함에 Takeout 파일이 없습니다. Takeout 압축 파일(.zip, .tgz)을 받은편지함 폴더에 넣어 주세요.'

async function listFiles(dir: string): Promise<InputFile[]> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const out: InputFile[] = []
  for (const name of names) {
    if (name.startsWith('.') || PARTIAL_RE.test(name)) continue
    const p = path.join(dir, name)
    try {
      const s = await stat(p)
      if (s.isFile()) out.push({ path: p, name, size: s.size, mtimeMs: s.mtimeMs })
    } catch {
      // vanished between readdir and stat
    }
  }
  return out
}

/** Newest Takeout archive (with its split parts), else all loose history/subscription files. */
export async function discoverInputs(inbox: string): Promise<Found | null> {
  const files = await listFiles(inbox)
  const archives = files.filter((f) => ARCHIVE_RE.test(f.name))
  if (archives.length) {
    const newest = archives.reduce((a, b) => (b.mtimeMs > a.mtimeMs ? b : a))
    const m = SPLIT_RE.exec(newest.name)
    let group = [newest]
    if (m) {
      const [, prefix, ext] = m
      group = archives.filter((f) => {
        const g = SPLIT_RE.exec(f.name)
        return !!g && g[1] === prefix && g[2].toLowerCase() === ext.toLowerCase()
      })
    }
    group.sort((a, b) => a.name.localeCompare(b.name))
    return { kind: 'archive', files: group }
  }
  const loose = files
    .filter((f) => LOOSE_RE.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name))
  return loose.length ? { kind: 'loose', files: loose } : null
}

export function sourceOf(found: Found): Analysis['source'] {
  return {
    name: found.files.map((f) => f.name).join(', '),
    size: found.files.reduce((s, f) => s + f.size, 0),
    modifiedAt: Math.max(...found.files.map((f) => f.mtimeMs)),
  }
}

export function sameSource(a: Analysis['source'], b: Analysis['source']): boolean {
  return (
    a.name === b.name && a.size === b.size && Math.floor(a.modifiedAt) === Math.floor(b.modifiedAt)
  )
}

export async function toInputs(found: Found): Promise<InputSource[]> {
  return Promise.all(
    found.files.map(async (f) => {
      const blob = await openAsBlob(f.path)
      return {
        name: f.name,
        size: blob.size,
        stream: () => blob.stream() as ReadableStream<Uint8Array>,
      }
    }),
  )
}

/** Everything in an Analysis that comes from the Takeout alone. */
export type AnalysisCore = Pick<
  Analysis,
  | 'source'
  | 'historyFormat'
  | 'counts'
  | 'sources'
  | 'notes'
  | 'includeMusic'
  | 'subscriptions'
  | 'events'
>

export async function parseFound(
  found: Found,
  config: Config,
  onProgress?: (p: Progress) => void,
): Promise<AnalysisCore> {
  const parsed = await parseInputs(
    await toInputs(found),
    { includeMusic: config.includeMusic, fallbackTzOffsetMinutes: -new Date().getTimezoneOffset() },
    onProgress,
  )
  return {
    source: sourceOf(found),
    historyFormat: parsed.historyFormat,
    counts: parsed.counts,
    sources: parsed.sources,
    notes: parsed.notes,
    includeMusic: config.includeMusic,
    subscriptions: parsed.subscriptions,
    events: parsed.events,
  }
}

/**
 * Subscribed channel ids, most watched first, and every watched video id: those of subscribed
 * channels first (the deck needs them), then the rest, newest watch first (for the Shorts vs
 * long-form counts over the whole history).
 */
export function enrichmentTargets(core: AnalysisCore): {
  channelIds: string[]
  videoIds: string[]
} {
  const subs = new Set(core.subscriptions.map((s) => s.channelId))
  const watches = new Map<string, number>()
  for (const e of core.events)
    if (subs.has(e.channelId)) watches.set(e.channelId, (watches.get(e.channelId) ?? 0) + 1)
  const rank = (id: string) => watches.get(id) ?? 0
  const channelIds = [...subs].sort((a, b) => rank(b) - rank(a))
  const videos = new Map<string, number>()
  for (const e of core.events) {
    if (e.videoId && subs.has(e.channelId) && !videos.has(e.videoId))
      videos.set(e.videoId, rank(e.channelId))
  }
  const videoIds = [...videos.keys()].sort((a, b) => videos.get(b)! - videos.get(a)!)
  const others = core.events
    .filter((e) => e.videoId !== null && !videos.has(e.videoId))
    .sort((a, b) => b.watchedAt - a.watchedAt)
  return { channelIds, videoIds: [...new Set([...videoIds, ...others.map((e) => e.videoId!)])] }
}

/** Core + cache → Analysis. `error` is the Korean message of the last enrichment run. */
export function composeAnalysis(
  core: AnalysisCore,
  cache: YtCache | null,
  config: Config,
  now: number,
  error?: string,
): Analysis {
  const { channelIds, videoIds } = enrichmentTargets(core)
  const channels: Record<string, ChannelEnrichment> = {}
  const videoDurations: Record<string, number | null> = {}
  let enrichment: EnrichmentStatus
  if (cache && config.apiKey) {
    for (const id of channelIds) {
      const c = cache.channels[id]
      if (!c) continue
      channels[id] = toEnrichment(c)
    }
    for (const id of videoIds) {
      const v = cache.videos[id]
      if (v) videoDurations[id] = v.d
    }
    const p = pendingWork(cache, channelIds, videoIds, now)
    enrichment = {
      enabled: true,
      complete: p.pendingChannels === 0 && p.pendingVideos === 0,
      pendingChannels: p.pendingChannels,
      pendingVideos: p.pendingVideos,
      unitsUsedToday: unitsToday(cache, now),
      ...(error ? { error } : {}),
    }
  } else {
    enrichment = {
      enabled: false,
      complete: false,
      pendingChannels: 0,
      pendingVideos: 0,
      unitsUsedToday: 0,
    }
  }
  const id = createHash('sha256')
    .update(
      JSON.stringify([PARSER_REVISION, core.source, core.includeMusic, channels, videoDurations]),
    )
    .digest('hex')
    .slice(0, 16)
  return {
    version: ANALYSIS_VERSION,
    parser: PARSER_REVISION,
    id,
    generatedAt: now,
    ...core,
    channels,
    videoDurations,
    enrichment,
  }
}

export async function writeAnalysis(paths: Paths, analysis: Analysis): Promise<void> {
  await writeFileAtomic(paths.analysisFile, await gzipAsync(JSON.stringify(analysis)))
}

export async function readAnalysis(paths: Paths): Promise<Analysis | null> {
  try {
    const a = JSON.parse(
      (await gunzipAsync(await readFile(paths.analysisFile))).toString('utf8'),
    ) as Analysis
    return a?.version === ANALYSIS_VERSION ? a : null
  } catch {
    return null
  }
}

export interface RunReport {
  state: 'analyzing' | 'enriching'
  message: string
  percent?: number
}

const n = (x: number) => x.toLocaleString('en-US')

function enrichMessage(p: EnrichProgress): RunReport {
  const label =
    p.phase === 'channels'
      ? '채널 정보 받는 중'
      : p.phase === 'uploads'
        ? '채널 업로드 확인 중'
        : p.phase === 'recent'
          ? '최근 영상 조회수 받는 중'
          : '영상 길이 받는 중'
  return {
    state: 'enriching',
    message: `${label} ${n(p.done)} / ${n(p.total)}`,
    percent: p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : undefined,
  }
}

/** Fetches missing enrichment for `core` and rewrites the analysis when something changed. */
export async function enrichAndWrite(
  ctx: Ctx,
  core: AnalysisCore,
  current: Analysis,
  report?: (r: RunReport) => void,
): Promise<Analysis> {
  const { config, paths } = ctx
  if (!config.apiKey) return current
  const now = ctx.now ?? Date.now
  const cache = await loadCache(paths.cacheFile, now())
  const { channelIds, videoIds } = enrichmentTargets(core)
  const before = pendingWork(cache, channelIds, videoIds, now())
  if (before.pendingChannels + before.pendingVideos === 0) return current
  report?.({ state: 'enriching', message: '채널·영상 정보 받는 중' })
  const result = await runEnrichment({
    apiKey: config.apiKey,
    cache,
    cacheFile: paths.cacheFile,
    channelIds,
    videoIds,
    dailyQuota: config.dailyQuota,
    fetch: ctx.fetch,
    now,
    onProgress: (p) => report?.(enrichMessage(p)),
  })
  const next = composeAnalysis(core, cache, config, now(), result.error)
  ctx.log?.(
    `enrichment: ${result.requests} requests, ${next.enrichment.unitsUsedToday} units today (${pacificDay(now())}), pending ${next.enrichment.pendingChannels} channels / ${next.enrichment.pendingVideos} videos`,
  )
  if (
    next.id !== current.id ||
    JSON.stringify(next.enrichment) !== JSON.stringify(current.enrichment)
  ) {
    await writeAnalysis(paths, next)
  }
  return next
}

/** Parse the inbox, write the analysis (with cached enrichment), then enrich. */
export async function runFull(ctx: Ctx, report?: (r: RunReport) => void): Promise<Analysis> {
  const found = await discoverInputs(ctx.paths.inbox)
  if (!found) throw new Error(MSG_NO_TAKEOUT)
  const now = ctx.now ?? Date.now
  let lastPercent = 0
  report?.({ state: 'analyzing', message: '시청 기록 분석 중 (0%)', percent: 0 })
  const core = await parseFound(found, ctx.config, (p: Progress) => {
    if (p.stage === 'read' && p.percent !== undefined) lastPercent = Math.round(p.percent)
    report?.({
      state: 'analyzing',
      message: `시청 기록 분석 중 (${lastPercent}%)`,
      percent: lastPercent,
    })
  })
  ctx.log?.(
    `parsed ${found.files.length} file(s), ${n(sourceOf(found).size)} bytes: ${n(core.events.length)} events, ${n(core.subscriptions.length)} subscriptions`,
  )
  const cache = ctx.config.apiKey ? await loadCache(ctx.paths.cacheFile, now()) : null
  const first = composeAnalysis(core, cache, ctx.config, now())
  await writeAnalysis(ctx.paths, first)
  return enrichAndWrite(ctx, core, first, report)
}

/** Enrichment only, for an existing analysis file (quota resumes, new API key). */
export async function runEnrichOnly(
  ctx: Ctx,
  report?: (r: RunReport) => void,
): Promise<Analysis | null> {
  const existing = await readAnalysis(ctx.paths)
  if (!existing) return null
  const now = ctx.now ?? Date.now
  const cache = ctx.config.apiKey ? await loadCache(ctx.paths.cacheFile, now()) : null
  const first = composeAnalysis(existing, cache, ctx.config, now())
  if (
    first.id !== existing.id ||
    JSON.stringify(first.enrichment) !== JSON.stringify(existing.enrichment)
  ) {
    await writeAnalysis(ctx.paths, first)
  }
  return enrichAndWrite(ctx, existing, first, report)
}

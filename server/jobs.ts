// Single-runner job queue: idle → analyzing → enriching → idle (or error), plus the inbox watcher.
import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { ANALYSIS_VERSION, PARSER_REVISION } from '../src/lib/analysis.ts'
import type { Analysis, EnrichmentStatus, ServerState, ServerStatus } from '../src/lib/analysis.ts'
import {
  discoverInputs,
  readAnalysis,
  runEnrichOnly,
  runFull,
  sameSource,
  sourceOf,
} from './analyze.ts'
import type { Ctx, Found, RunReport } from './analyze.ts'

type Kind = 'full' | 'enrich'

interface Latest {
  id: string
  generatedAt: number
  sourceName: string
  source: Analysis['source']
  includeMusic: boolean
  parser: number
  enrichment: EnrichmentStatus
}

export interface JobsOptions {
  /** Watch the inbox for new Takeout files (default true). */
  watch?: boolean
  /** Retry incomplete enrichment this often (default 1 hour; 0 disables). */
  retryEveryMs?: number
  debounceMs?: number
  stableCheckMs?: number
}

const toLatest = (a: Analysis): Latest => ({
  id: a.id,
  generatedAt: a.generatedAt,
  sourceName: a.source.name,
  source: a.source,
  includeMusic: a.includeMusic,
  parser: a.parser ?? 1,
  enrichment: a.enrichment,
})

export class Jobs {
  private state: ServerState = 'idle'
  private message: string | undefined
  private percent: number | undefined
  private latest: Latest | null = null
  private queued: Kind | null = null
  private running: Promise<void> | null = null
  private watcher: FSWatcher | null = null
  private timers = new Set<NodeJS.Timeout>()
  private closed = false
  private waiting = false

  private ctx: Ctx
  private opts: JobsOptions

  constructor(ctx: Ctx, opts: JobsOptions = {}) {
    this.ctx = ctx
    this.opts = opts
  }

  private log(s: string) {
    this.ctx.log?.(s)
  }

  async status(): Promise<ServerStatus> {
    const found = await discoverInputs(this.ctx.paths.inbox)
    const l = this.latest
    return {
      version: ANALYSIS_VERSION,
      state: this.state,
      analysis: l
        ? {
            id: l.id,
            generatedAt: l.generatedAt,
            sourceName: l.sourceName,
            enrichment: l.enrichment,
          }
        : null,
      inboxHasTakeout: !!found,
      inbox: this.ctx.config.inbox,
      ...(this.message ? { message: this.message } : {}),
      ...(this.percent !== undefined ? { percent: this.percent } : {}),
    }
  }

  /** Request a run; if one is in progress a single follow-up run is queued. */
  request(kind: Kind): void {
    if (this.closed) return
    if (this.running) {
      this.queued = this.queued === 'full' || kind === 'full' ? 'full' : 'enrich'
      return
    }
    this.running = this.loop(kind)
  }

  /** Resolves when no run is active or queued. */
  async idle(): Promise<void> {
    while (this.running) await this.running
  }

  private async loop(first: Kind): Promise<void> {
    let kind: Kind | null = first
    while (kind && !this.closed) {
      try {
        const report = (r: RunReport) => {
          this.state = r.state
          this.message = r.message
          this.percent = r.percent
        }
        this.state = kind === 'full' ? 'analyzing' : 'enriching'
        this.message = undefined
        this.percent = undefined
        const a =
          kind === 'full' ? await runFull(this.ctx, report) : await runEnrichOnly(this.ctx, report)
        if (a) this.latest = toLatest(a)
        this.state = 'idle'
        this.message = undefined
        this.percent = undefined
      } catch (e) {
        this.state = 'error'
        this.message = `분석에 실패했습니다: ${(e as Error).message}`
        this.percent = undefined
        this.log(`run failed: ${(e as Error).message}`)
      }
      kind = this.queued
      this.queued = null
    }
    this.running = null
  }

  /** Startup decision + watcher + hourly retry. */
  async start(): Promise<void> {
    const { paths, config } = this.ctx
    await mkdir(paths.inbox, { recursive: true })
    const existing = await readAnalysis(paths)
    if (existing) this.latest = toLatest(existing)
    const found = await discoverInputs(paths.inbox)
    if (found && this.sourceChanged(found)) {
      this.log('starting analysis of the inbox Takeout')
      this.request('full')
    } else if (this.needsEnrichment()) {
      this.request('enrich')
    }
    if (this.opts.watch !== false) this.watchInbox()
    const every = this.opts.retryEveryMs ?? 3600_000
    if (every > 0) {
      const t = setInterval(() => {
        if (config.apiKey && this.needsEnrichment()) this.request('enrich')
      }, every)
      t.unref()
      this.timers.add(t)
    }
  }

  private sourceChanged(found: Found): boolean {
    const l = this.latest
    if (!l) return true
    return (
      !sameSource(l.source, sourceOf(found)) ||
      l.includeMusic !== this.ctx.config.includeMusic ||
      l.parser !== PARSER_REVISION
    )
  }

  private needsEnrichment(): boolean {
    const l = this.latest
    return !!l && !!this.ctx.config.apiKey && (!l.enrichment.enabled || !l.enrichment.complete)
  }

  private watchInbox() {
    let debounce: NodeJS.Timeout | undefined
    try {
      this.watcher = watch(this.ctx.paths.inbox, (_event, filename) => {
        if (filename && String(filename).startsWith('.')) return
        clearTimeout(debounce)
        debounce = setTimeout(() => void this.onInboxChange(), this.opts.debounceMs ?? 2000)
        this.timers.add(debounce)
      })
      this.watcher.on('error', () => {})
    } catch (e) {
      this.log(`inbox watch unavailable: ${(e as Error).message}`)
    }
  }

  /** Waits until the inbox files stop growing (two equal readings), then analyses if changed. */
  private async onInboxChange() {
    if (this.waiting || this.closed) return
    this.waiting = true
    try {
      const every = this.opts.stableCheckMs ?? 1000
      let prev = -1
      for (;;) {
        const found = await discoverInputs(this.ctx.paths.inbox)
        if (!found) return
        const size = found.files.reduce((s, f) => s + f.size, 0)
        if (size > 0 && size === prev) {
          if (this.sourceChanged(found)) {
            this.log('inbox changed, starting analysis')
            this.request('full')
          }
          return
        }
        prev = size
        await new Promise<void>((r) => {
          const t = setTimeout(r, every)
          this.timers.add(t)
        })
        if (this.closed) return
      }
    } finally {
      this.waiting = false
    }
  }

  async close(): Promise<void> {
    this.closed = true
    this.watcher?.close()
    for (const t of this.timers) {
      clearTimeout(t)
      clearInterval(t)
    }
    this.timers.clear()
    await this.idle()
  }
}

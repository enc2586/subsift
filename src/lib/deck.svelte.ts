/* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw), never mutated in place */
import {
  deleteDecision,
  getDecisions,
  getSettings,
  historySize,
  loadImport,
  popHistory,
  pushHistory,
  putChannels,
  putDecision,
  putDecisions,
  clearHistory,
} from './db'
import type { Decision, DecisionRecord } from './db'
import { unsubChannels } from './export'
import { buildQueue, countDecisions } from './deck-logic'
import type { DeckCounts } from './deck-logic'
import { sortChannels, suggest } from './stats'
import type { SortMode, Thresholds } from './stats'
import type { ChannelReport } from './types'

export class DeckState {
  #channels = $state.raw<ChannelReport[]>([])
  #byId = new Map<string, ChannelReport>()
  #decisions = $state.raw(new Map<string, DecisionRecord>())
  #queue = $state.raw<string[]>([])
  #historyCount = $state(0)
  #sortMode: SortMode
  #now: number
  /** Serialises persistence so writes and undo pops hit IndexedDB in call order. */
  #chain: Promise<unknown> = Promise.resolve()

  constructor(
    channels: ChannelReport[],
    decisions: Map<string, DecisionRecord>,
    sortMode: SortMode = 'suggestion',
    now?: number,
  ) {
    this.#sortMode = sortMode
    this.#now =
      now ?? (channels.reduce((m, c) => Math.max(m, c.stats.lastWatchedAt ?? 0), 0) || Date.now())
    this.#byId = new Map(channels.map((c) => [c.channelId, c]))
    this.#channels = sortChannels(channels, sortMode)
    this.#decisions = new Map(decisions)
    this.#queue = buildQueue(this.#channels, this.#decisions)
  }

  static async load(): Promise<DeckState | null> {
    const imp = await loadImport()
    if (!imp) return null
    const [decisions, settings, hist] = await Promise.all([
      getDecisions(),
      getSettings(),
      historySize(),
    ])
    const deck = new DeckState(imp.channels, decisions, settings.sortMode, imp.meta.now)
    deck.#historyCount = hist
    return deck
  }

  get channels(): ChannelReport[] {
    return this.#channels
  }

  get decisions(): Map<string, DecisionRecord> {
    return this.#decisions
  }

  get unsubscribed(): ChannelReport[] {
    return unsubChannels(this.#channels, this.#decisions)
  }

  get current(): ChannelReport | null {
    const id = this.#queue[0]
    return id === undefined ? null : (this.#byId.get(id) ?? null)
  }

  get upcoming(): ChannelReport[] {
    return this.#queue
      .slice(1, 3)
      .map((id) => this.#byId.get(id))
      .filter((c): c is ChannelReport => c !== undefined)
  }

  get counts(): DeckCounts {
    const c = countDecisions(this.#channels.length, this.#decisions)
    return { ...c, remaining: this.#queue.length }
  }

  get canUndo(): boolean {
    return this.#historyCount > 0
  }

  get done(): boolean {
    return this.#queue.length === 0
  }

  decisionOf(channelId: string): DecisionRecord | undefined {
    return this.#decisions.get(channelId)
  }

  #enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(job)
    this.#chain = run.catch(() => undefined)
    return run
  }

  #applyDecision(channelId: string, next: DecisionRecord | null, front: boolean): void {
    const decisions = new Map(this.#decisions)
    if (next) decisions.set(channelId, next)
    else decisions.delete(channelId)
    this.#decisions = decisions

    const rest = this.#queue.filter((id) => id !== channelId)
    if (front) this.#queue = [channelId, ...rest]
    else if (next?.decision === 'skip') this.#queue = [...rest, channelId]
    else this.#queue = rest
  }

  decide(d: Decision): Promise<void> {
    const cur = this.current
    if (!cur) return Promise.resolve()
    return this.#record(cur.channelId, { channelId: cur.channelId, decision: d, at: Date.now() })
  }

  setDecision(channelId: string, d: Decision | null): Promise<void> {
    if (!this.#byId.has(channelId)) return Promise.resolve()
    const next = d ? { channelId, decision: d, at: Date.now() } : null
    return this.#record(channelId, next)
  }

  #record(channelId: string, next: DecisionRecord | null): Promise<void> {
    const prev = this.#decisions.get(channelId) ?? null
    // An un-decided channel goes to the front so the user sees it right away.
    this.#applyDecision(channelId, next, next === null)
    this.#historyCount++
    return this.#enqueue(async () => {
      if (next) await putDecision(next)
      else await deleteDecision(channelId)
      await pushHistory({ channelId, prev, next })
    })
  }

  async undo(): Promise<ChannelReport | null> {
    if (this.#historyCount <= 0) return null
    this.#historyCount--
    const entry = await this.#enqueue(async () => {
      const e = await popHistory()
      if (!e) return null
      if (e.prev) await putDecision(e.prev)
      else await deleteDecision(e.channelId)
      return e
    })
    if (!entry) {
      this.#historyCount = 0
      return null
    }
    this.#applyDecision(entry.channelId, entry.prev, true)
    return this.#byId.get(entry.channelId) ?? null
  }

  /**
   * Imports decisions for channels present in this deck; others count as ignored.
   * 'merge' lets imported records overwrite existing ones; 'replace' drops all existing
   * decisions first. The undo history is cleared either way (it would no longer match).
   */
  importDecisions(
    records: DecisionRecord[],
    mode: 'merge' | 'replace',
  ): Promise<{ applied: number; ignored: number }> {
    const valid = records.filter((r) => this.#byId.has(r.channelId))
    const decisions =
      mode === 'replace' ? new Map<string, DecisionRecord>() : new Map(this.#decisions)
    for (const r of valid) decisions.set(r.channelId, { ...r })
    this.#decisions = decisions
    this.#queue = buildQueue(this.#channels, decisions)
    this.#historyCount = 0
    const result = { applied: valid.length, ignored: records.length - valid.length }
    return this.#enqueue(async () => {
      await putDecisions(valid, mode === 'replace')
      await clearHistory()
      return result
    })
  }

  /** Recomputes suggestions with new thresholds; decisions are kept. */
  applyThresholds(t: Thresholds): Promise<void> {
    const total = this.#channels.length
    const updated = this.#channels.map((c) => ({
      ...c,
      suggestion: suggest(c.stats, total, this.#now, t),
    }))
    this.#byId = new Map(updated.map((c) => [c.channelId, c]))
    this.#channels = sortChannels(updated, this.#sortMode)
    this.#queue = buildQueue(this.#channels, this.#decisions)
    return this.#enqueue(() => putChannels(updated))
  }

  resort(mode: SortMode): void {
    this.#sortMode = mode
    this.#channels = sortChannels(this.#channels, mode)
    this.#queue = buildQueue(this.#channels, this.#decisions)
  }
}

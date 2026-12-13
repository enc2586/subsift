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
import { getDoneChannelIds } from './unsub-queue'
import { buildQueue, countDecisions } from './deck-logic'
import type { DeckCounts } from './deck-logic'
import { assess } from './assess'
import { l } from './i18n.svelte'
import type { Assessment } from './assess'
import { DEFAULT_THRESHOLDS, sortChannels, suggest } from './stats'
import type { SortMode, Thresholds } from './stats'
import type { ChannelReport } from './types'
import { planDecisions } from './sift-plan'
import type { SiftPlan } from './sift-plan'

export class DeckState {
  #channels = $state.raw<ChannelReport[]>([])
  #byId = new Map<string, ChannelReport>()
  #decisions = $state.raw(new Map<string, DecisionRecord>())
  #queue = $state.raw<string[]>([])
  #historyCount = $state(0)
  #thresholds = $state.raw<Thresholds>(DEFAULT_THRESHOLDS)
  /**
   * Channels actually unsubscribed on YouTube (unsubQueue status 'done'). Their decision is final:
   * setDecision refuses them, importDecisions keeps their 'unsub', and undo discards history
   * entries about them (see undo()).
   */
  #unsubscribed = $state.raw(new Set<string>())
  #sortMode: SortMode
  #seed: number
  #now: number
  /** Serialises persistence so writes and undo pops hit IndexedDB in call order. */
  #chain: Promise<unknown> = Promise.resolve()

  constructor(
    channels: ChannelReport[],
    decisions: Map<string, DecisionRecord>,
    sortMode: SortMode = 'suggestion',
    now?: number,
    seed = 0,
  ) {
    this.#sortMode = sortMode
    this.#seed = seed
    this.#now =
      now ?? (channels.reduce((m, c) => Math.max(m, c.stats.lastWatchedAt ?? 0), 0) || Date.now())
    this.#byId = new Map(channels.map((c) => [c.channelId, c]))
    this.#channels = sortChannels(channels, sortMode, seed)
    this.#decisions = new Map(decisions)
    this.#queue = buildQueue(this.#channels, this.#decisions)
  }

  static async load(): Promise<DeckState | null> {
    const imp = await loadImport()
    if (!imp) return null
    const [decisions, settings, hist, done] = await Promise.all([
      getDecisions(),
      getSettings(),
      historySize(),
      getDoneChannelIds(),
    ])
    const deck = new DeckState(
      imp.channels,
      decisions,
      settings.sortMode,
      imp.meta.now,
      settings.shuffleSeed,
    )
    deck.#historyCount = hist
    deck.#unsubscribed = done
    deck.#thresholds = settings.thresholds
    return deck
  }

  get now(): number {
    return this.#now
  }

  get thresholds(): Thresholds {
    return this.#thresholds
  }

  /** Keep / unsubscribe recommendation with reasons, under the current thresholds. */
  assess(c: ChannelReport): Assessment {
    return assess(
      c,
      this.#now,
      this.#thresholds,
      this.#channels.length,
      -new Date().getTimezoneOffset(),
      l(),
    )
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

  /** True once the channel was actually unsubscribed on YouTube; its decision is locked. */
  isUnsubscribed(channelId: string): boolean {
    return this.#unsubscribed.has(channelId)
  }

  get unsubscribedIds(): ReadonlySet<string> {
    return this.#unsubscribed
  }

  /** Called by the unsubscribe runner as each row becomes 'done' (it is persisted there). */
  markUnsubscribed(channelId: string): void {
    if (this.#unsubscribed.has(channelId)) return
    this.#unsubscribed = new Set(this.#unsubscribed).add(channelId)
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

  /** Refused (no-op) for channels already unsubscribed on YouTube. */
  setDecision(channelId: string, d: Decision | null): Promise<void> {
    if (!this.#byId.has(channelId) || this.#unsubscribed.has(channelId)) return Promise.resolve()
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

  /**
   * Undoes the most recent decision. History entries about channels already unsubscribed on
   * YouTube cannot be undone (the real unsubscription is final); they are popped and discarded,
   * and the next older entry is undone instead. Returns null when nothing undoable is left.
   */
  async undo(): Promise<ChannelReport | null> {
    if (this.#historyCount <= 0) return null
    this.#historyCount--
    let discarded = 0
    const entry = await this.#enqueue(async () => {
      for (;;) {
        const e = await popHistory()
        if (!e) return null
        if (this.#unsubscribed.has(e.channelId)) {
          discarded++
          continue
        }
        if (e.prev) await putDecision(e.prev)
        else await deleteDecision(e.channelId)
        return e
      }
    })
    this.#historyCount = Math.max(0, this.#historyCount - discarded)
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
    // Channels already unsubscribed on YouTube keep their decision (counted as ignored).
    const valid = records.filter(
      (r) => this.#byId.has(r.channelId) && !this.#unsubscribed.has(r.channelId),
    )
    const kept = [...this.#decisions.values()].filter((r) => this.#unsubscribed.has(r.channelId))
    const decisions =
      mode === 'replace' ? new Map(kept.map((r) => [r.channelId, r])) : new Map(this.#decisions)
    for (const r of valid) decisions.set(r.channelId, { ...r })
    this.#decisions = decisions
    this.#queue = buildQueue(this.#channels, decisions)
    this.#historyCount = 0
    const result = { applied: valid.length, ignored: records.length - valid.length }
    const writes = mode === 'replace' ? [...kept, ...valid] : valid
    return this.#enqueue(async () => {
      await putDecisions(writes, mode === 'replace')
      await clearHistory()
      return result
    })
  }

  /**
   * Decides the groups the plan does not send through the deck (see planDecisions). Not part of
   * the undo history: the deck's undo only takes back swipes. Each one can still be changed on
   * the result screen. Resolves to the number of channels decided.
   */
  applyPlan(plan: SiftPlan): Promise<number> {
    const records = planDecisions(
      this.#channels,
      this.#decisions,
      plan,
      Date.now(),
      this.#unsubscribed,
    )
    if (records.length === 0) return Promise.resolve(0)
    const decisions = new Map(this.#decisions)
    for (const r of records) decisions.set(r.channelId, r)
    this.#decisions = decisions
    this.#queue = buildQueue(this.#channels, decisions)
    return this.#enqueue(async () => {
      await putDecisions(records, false)
      return records.length
    })
  }

  /** Recomputes suggestions with new thresholds; decisions are kept. */
  applyThresholds(t: Thresholds): Promise<void> {
    this.#thresholds = t
    const total = this.#channels.length
    const updated = this.#channels.map((c) => ({
      ...c,
      suggestion: suggest(c.stats, total, this.#now, t, c.activity),
    }))
    this.#byId = new Map(updated.map((c) => [c.channelId, c]))
    this.#channels = sortChannels(updated, this.#sortMode, this.#seed)
    this.#queue = buildQueue(this.#channels, this.#decisions)
    return this.#enqueue(() => putChannels(updated))
  }

  resort(mode: SortMode, seed = this.#seed): void {
    this.#sortMode = mode
    this.#seed = seed
    this.#channels = sortChannels(this.#channels, mode, seed)
    this.#queue = buildQueue(this.#channels, this.#decisions)
  }
}

/* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw), never mutated in place */
import {
  getDecisions,
  getSettings,
  loadImport,
  putChannels,
  putDecisions,
  recordDecision,
  undoLast,
  undoableCount,
} from './db'
import type { Decision, DecisionRecord } from './db'
import { unsubChannels } from './export'
import { getDoneChannelIds } from './unsub-queue'
import { liveTabs } from './tab-sync'
import { buildQueue, countDecisions, mergeQueue } from './deck-logic'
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
  /** Jobs queued on #chain that have not settled yet. */
  #pending = 0
  /**
   * Memory may differ from IndexedDB (a write failed, or reload() was asked for): re-read it once
   * the queue is empty (see #settle).
   */
  #stale = false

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
      liveTabs().then(undoableCount),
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

  /**
   * Called by the unsubscribe runner as each row becomes 'done' (it is persisted there, and other
   * tabs are told: they lock it on reload()).
   */
  markUnsubscribed(channelId: string): void {
    if (this.#unsubscribed.has(channelId)) return
    this.#unsubscribed = new Set(this.#unsubscribed).add(channelId)
  }

  /**
   * Queues a write. Memory changes before the write (so the screen answers at once); if the write
   * fails, memory is re-read from IndexedDB before the promise rejects, so what the screen shows
   * is what is stored. Writes queued behind a failed one still run; the re-read waits for them.
   */
  #enqueue<T>(job: () => Promise<T>): Promise<T> {
    this.#pending++
    const run = this.#chain.then(job).then(
      async (value) => {
        await this.#settle()
        return value
      },
      async (err: unknown) => {
        this.#stale = true
        // The write's own error is the one to report, even if the re-read fails as well.
        await this.#settle().catch(() => undefined)
        throw err
      },
    )
    this.#chain = run.catch(() => undefined)
    return run
  }

  /** After a job settles: if memory may be stale and no other job is queued, re-read it. */
  async #settle(): Promise<void> {
    this.#pending--
    if (this.#pending > 0 || !this.#stale) return
    this.#stale = false
    try {
      await this.#restore()
    } catch (err) {
      this.#stale = true
      throw err
    }
  }

  /**
   * Replaces the decisions, the undo count and the unsubscribed set in memory with what IndexedDB
   * holds, and rebuilds the queue (cards already queued keep their order). Channels, thresholds
   * and sort order are left alone. If a call changed memory while this was reading, it does not
   * apply (that call's write is still queued) and leaves #stale set for the next #settle.
   */
  async #restore(): Promise<void> {
    const [decisions, hist, done] = await Promise.all([
      getDecisions(),
      liveTabs().then(undoableCount),
      getDoneChannelIds(),
    ])
    if (this.#pending > 0) {
      this.#stale = true
      return
    }
    // Only channels of this import (saveImport drops the rest; another tab may import anew).
    for (const id of decisions.keys()) if (!this.#byId.has(id)) decisions.delete(id)
    this.#decisions = decisions
    this.#historyCount = hist
    // An unsubscription is final, and markUnsubscribed may run just before it is stored.
    this.#unsubscribed = new Set([...this.#unsubscribed, ...done])
    this.#queue = mergeQueue(this.#queue, buildQueue(this.#channels, decisions))
  }

  /**
   * Re-reads decisions, the undo count and unsubscribed channels from IndexedDB, after writes
   * already queued have finished. For changes made outside this DeckState: App.svelte calls it
   * when another tab says it changed them (tab-sync).
   */
  reload(): Promise<void> {
    this.#stale = true
    return this.#enqueue(() => Promise.resolve())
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

  /**
   * Refused (no-op) for channels already unsubscribed on YouTube. recordDecision refuses them too,
   * for an unsubscription in another tab this one has not heard about yet.
   */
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
      // Locked in the meantime (another tab unsubscribed it on YouTube): re-read what is stored.
      if (!(await recordDecision(channelId, next, { channelId, prev, next }))) this.#stale = true
    })
  }

  /**
   * Undoes this tab's most recent decision (decisions of another open tab are that tab's to undo).
   * History entries about channels already unsubscribed on YouTube cannot be undone (the real
   * unsubscription is final), nor those whose decision another tab changed since; they are popped
   * and discarded, and the next older entry is undone instead. Returns null when nothing undoable
   * is left. See db.ts undoLast.
   */
  undo(): Promise<ChannelReport | null> {
    if (this.#historyCount <= 0) return Promise.resolve(null)
    this.#historyCount--
    // One transaction: if it fails, nothing was undone and memory is re-read (see #enqueue).
    // Memory follows inside the job, so a re-read after it sees the same state.
    return this.#enqueue(async () => {
      const { entry, discarded } = await undoLast(
        (id) => this.#unsubscribed.has(id),
        await liveTabs(),
      )
      this.#historyCount = Math.max(0, this.#historyCount - discarded)
      // A discarded entry may be about a change this tab has not heard of: re-read afterwards.
      if (discarded > 0) this.#stale = true
      if (!entry) {
        this.#historyCount = 0
        return null
      }
      this.#applyDecision(entry.channelId, entry.prev, true)
      return this.#byId.get(entry.channelId) ?? null
    })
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
      if ((await putDecisions(writes, mode === 'replace', true)) > 0) this.#stale = true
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
      // Some were locked in the meantime (another tab): re-read what is stored.
      if ((await putDecisions(records, false)) > 0) this.#stale = true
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

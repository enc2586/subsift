import { SvelteMap } from 'svelte/reactivity'
import { getDb } from './db'
import type { ChannelInfo } from './db'
import { ensureInfo } from './channel-info'
import { msg } from './i18n/msg'
import type { Msg } from './i18n/msg'

/** Reactive cache of YouTube API channel info, mirrored in IndexedDB (`channelInfo`). */
class ChannelInfoStore {
  readonly map = new SvelteMap<string, ChannelInfo>()
  /** Korean status line for Settings / Result; '' when all is well. */
  status = $state<Msg | string>('')
  running = $state(false)
  #loaded: Promise<void> | null = null
  #abort: AbortController | null = null
  #generation = 0

  load(): Promise<void> {
    this.#loaded ??= (async () => {
      const all = await (await getDb()).getAll('channelInfo')
      for (const i of all) this.map.set(i.channelId, i)
    })()
    return this.#loaded
  }

  /** Re-reads IndexedDB (after the server analysis wrote new entries). */
  reload(): Promise<void> {
    this.#loaded = null
    return this.load()
  }

  /** Stores entries that came from elsewhere (hosted server lookups). */
  async put(infos: ChannelInfo[]): Promise<void> {
    if (infos.length === 0) return
    await this.load()
    const db = await getDb()
    const tx = db.transaction('channelInfo', 'readwrite')
    await Promise.all([...infos.map((i) => tx.store.put(i)), tx.done])
    for (const i of infos) this.map.set(i.channelId, i)
  }

  get(channelId: string): ChannelInfo | undefined {
    return this.map.get(channelId)
  }

  /** Never runs without a key. Newer calls supersede older ones (priority changes). */
  async ensure(ids: string[], apiKey: string): Promise<void> {
    if (!apiKey) return
    await this.load()
    this.#abort?.abort()
    const abort = (this.#abort = new AbortController())
    const gen = ++this.#generation
    this.running = true
    this.status = ''
    try {
      const r = await ensureInfo(ids, this.map, apiKey, {
        signal: abort.signal,
        onBatch: async (infos) => {
          const db = await getDb()
          const tx = db.transaction('channelInfo', 'readwrite')
          await Promise.all([...infos.map((i) => tx.store.put(i)), tx.done])
          for (const i of infos) this.map.set(i.channelId, i)
        },
      })
      if (gen === this.#generation && r.error) this.status = r.error
    } catch {
      if (gen === this.#generation) this.status = msg('settings.thumbsSaveFailed')
    } finally {
      if (gen === this.#generation) this.running = false
    }
  }

  stop(): void {
    this.#abort?.abort()
    this.#generation++
    this.running = false
  }

  async clear(): Promise<void> {
    this.stop()
    await this.load()
    await (await getDb()).clear('channelInfo')
    this.map.clear()
    this.status = ''
  }

  /** After "delete all data": the DB is gone, drop in-memory state too. */
  reset(): void {
    this.stop()
    this.map.clear()
    this.status = ''
    this.#loaded = null
  }
}

export const channelInfo = new ChannelInfoStore()

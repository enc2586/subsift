import { SvelteMap } from 'svelte/reactivity'
import { getDb } from './db'
import type { ChannelInfo } from './db'

/**
 * Reactive cache of channel details (thumbnails, handles, recent uploads) from the hosted
 * lookups, mirrored in IndexedDB (`channelInfo`).
 */
class ChannelInfoStore {
  readonly map = new SvelteMap<string, ChannelInfo>()
  #loaded: Promise<void> | null = null

  load(): Promise<void> {
    this.#loaded ??= (async () => {
      const all = await (await getDb()).getAll('channelInfo')
      for (const i of all) this.map.set(i.channelId, i)
    })()
    return this.#loaded
  }

  /** Stores entries from the hosted server's lookups. */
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

  /** True when one of these channels has a YouTube picture: a screen showing it must credit YouTube. */
  hasPicture(ids: Iterable<string>): boolean {
    for (const id of ids) if (this.map.get(id)?.thumbnailUrl) return true
    return false
  }

  /** After "delete all data": the DB is gone, drop in-memory state too. */
  reset(): void {
    this.map.clear()
    this.#loaded = null
  }
}

export const channelInfo = new ChannelInfoStore()

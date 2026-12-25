import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import '../src/lib/i18n/core'
import { cloudSync } from '../src/lib/cloud-sync.svelte'
import { clearAll, loadImport, putMeta, reopenDb, saveImport } from '../src/lib/db'
import type { ImportMeta } from '../src/lib/db'
import type { WatchEvent } from '../src/lib/types'
import { ch } from './channel-fixture'

const CH = (n: number) => `UC${String(n).padStart(22, 'a')}`
const VID = (n: number) => `v${String(n).padStart(10, '0')}`

function meta(importedAt: number): ImportMeta {
  return {
    importedAt,
    counts: { total: 1, kept: 1, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0, badDate: 0 },
    historyFormat: 'json',
    sources: { history: null, subscriptions: null },
    now: 1000,
    firstAt: 1,
    totalWatches365d: 1,
    subscriptionCount: 1,
    eventCount: 1,
  }
}
const ev: WatchEvent = {
  videoId: VID(1),
  channelId: CH(1),
  watchedAt: 1000,
  isShorts: false,
  title: 't',
}

const json = (b: unknown) =>
  new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } })

function fakeFetch(onCall?: () => Promise<void>) {
  return (async (url: string, init: RequestInit) => {
    await onCall?.()
    const ids = (JSON.parse(String(init.body)) as { ids: string[] }).ids
    if (url.endsWith('channels'))
      return json({
        version: 1,
        channels: Object.fromEntries(
          ids.map((id) => [id, { found: true, fetchedAt: Date.now(), recentUploads: [] }]),
        ),
        pending: [],
      })
    return json({
      version: 1,
      durations: Object.fromEntries(ids.map((id) => [id, 300])),
      pending: [],
    })
  }) as unknown as typeof fetch
}

beforeEach(async () => {
  cloudSync.stop()
  await clearAll()
  reopenDb()
})

describe('cloudSync', () => {
  it('stores lookups with the import and recomputes stats', async () => {
    await saveImport([ch(CH(1))], [ev], meta(1))
    expect(await cloudSync.run(fakeFetch())).toBe(true)
    const imp = await loadImport()
    expect(imp?.meta.videoDurations?.[VID(1)]).toBe(300)
    expect(imp?.meta.cloudChannels?.[CH(1)]?.found).toBe(true)
    expect(imp?.meta.enrichment?.complete).toBe(true)
    // Nothing left to ask: a second run is a no-op.
    expect(await cloudSync.run(fakeFetch())).toBe(false)
  })

  it('still refreshes a stale channel once every lookup is complete', async () => {
    await saveImport([ch(CH(1))], [ev], meta(1))
    expect(await cloudSync.run(fakeFetch())).toBe(true)
    const imp = (await loadImport())!
    const old = imp.meta.cloudChannels![CH(1)]
    await putMeta({
      ...imp.meta,
      cloudChannels: { [CH(1)]: { ...old, fetchedAt: Date.now() - 31 * 86_400_000 } },
    })
    let calls = 0
    expect(await cloudSync.run(fakeFetch(async () => void calls++))).toBe(true)
    expect(calls).toBe(1)
    expect((await loadImport())?.meta.cloudChannels?.[CH(1)]?.fetchedAt).toBeGreaterThan(
      Date.now() - 60_000,
    )
  })

  it('never writes over a file imported while the lookups ran', async () => {
    await saveImport([ch(CH(1))], [ev], meta(1))
    let swapped = false
    const fetchFn = fakeFetch(async () => {
      if (swapped) return
      swapped = true
      await saveImport([ch(CH(2))], [{ ...ev, channelId: CH(2) }], meta(2))
    })
    expect(await cloudSync.run(fetchFn)).toBe(false)
    const imp = await loadImport()
    expect(imp?.meta.importedAt).toBe(2)
    expect(imp?.channels.map((c) => c.channelId)).toEqual([CH(2)])
    expect(imp?.meta.cloudChannels).toBeUndefined()
  })

  it('honours stop() called while loadImport() is still pending', async () => {
    await saveImport([ch(CH(1))], [ev], meta(1))
    let calls = 0
    const pending = cloudSync.run(fakeFetch(async () => void calls++))
    // running and abort controller must already be armed before loadImport() settles
    expect(cloudSync.running).toBe(true)
    cloudSync.stop()
    expect(cloudSync.running).toBe(false)
    expect(await pending).toBe(false)
    expect(calls).toBe(0)
    expect((await loadImport())?.meta.cloudChannels).toBeUndefined()
  })

  it('ignores a second run() started before the first finishes loadImport()', async () => {
    await saveImport([ch(CH(1))], [ev], meta(1))
    let calls = 0
    const fetchFn = fakeFetch(async () => void calls++)
    const first = cloudSync.run(fetchFn)
    const second = cloudSync.run(fetchFn)
    expect(await second).toBe(false)
    expect(await first).toBe(true)
    // One channels call and one videos call from the single run.
    expect(calls).toBe(2)
  })
})

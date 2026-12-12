import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { ANALYSIS_VERSION } from '../src/lib/analysis'
import type { Analysis, ServerStatus } from '../src/lib/analysis'
import { clearAll, getDb, getSettings, loadEvents, loadImport, putSettings } from '../src/lib/db'
import { DEFAULT_SETTINGS } from '../src/lib/db'
import { fetchAnalysis, getServerStatus, importAnalysis } from '../src/lib/local-server'
import { DAY } from '../src/lib/stats'

const json = (body: unknown, status = 200, type = 'application/json; charset=utf-8') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': type },
  })

const STATUS: ServerStatus = {
  version: ANALYSIS_VERSION,
  state: 'idle',
  analysis: null,
  inboxHasTakeout: false,
  inbox: 'private/inbox',
}

describe('getServerStatus', () => {
  it('returns the status for JSON', async () => {
    const s = await getServerStatus((async () => json(STATUS)) as typeof fetch)
    expect(s?.inbox).toBe('private/inbox')
  })
  it('requests the relative path', async () => {
    let url = ''
    await getServerStatus(
      (async (u: string) => ((url = u), json(STATUS))) as unknown as typeof fetch,
    )
    expect(url).toBe('api/status')
  })
  it('null for an HTML answer (dev server fallback)', async () => {
    expect(
      await getServerStatus((async () =>
        json('<!doctype html>', 200, 'text/html')) as typeof fetch),
    ).toBeNull()
  })
  it('null for 404, network error and version mismatch', async () => {
    expect(await getServerStatus((async () => json({}, 404)) as typeof fetch)).toBeNull()
    expect(
      await getServerStatus((async () => {
        throw new TypeError('network')
      }) as typeof fetch),
    ).toBeNull()
    expect(
      await getServerStatus((async () => json({ ...STATUS, version: 99 })) as typeof fetch),
    ).toBeNull()
  })
  it('times out via abort', async () => {
    const f = ((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))
      })) as unknown as typeof fetch
    expect(await getServerStatus(f)).toBeNull()
  }, 10_000)
})

const GEN = Date.UTC(2026, 5, 15)
const cid = (c: string) => 'UC' + c.repeat(22)

function analysis(over: Partial<Analysis> = {}): Analysis {
  return {
    version: ANALYSIS_VERSION,
    id: 'an-1',
    generatedAt: GEN,
    source: { name: 'takeout.zip', size: 1, modifiedAt: 1 },
    historyFormat: 'html',
    counts: { total: 3, kept: 3, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0 },
    sources: { history: 'h.html', subscriptions: 's.csv' },
    notes: [],
    includeMusic: false,
    subscriptions: ['A', 'B'].map((c) => ({
      channelId: cid(c),
      title: `Ch ${c}`,
      url: `https://www.youtube.com/channel/${cid(c)}`,
    })),
    events: [
      {
        channelId: cid('A'),
        videoId: 'a1aaaaaaaaa',
        watchedAt: GEN - DAY,
        isShorts: false,
        title: 'x',
      },
      {
        channelId: cid('A'),
        videoId: 'a1aaaaaaaaa',
        watchedAt: GEN - 2 * DAY,
        isShorts: false,
        title: 'x',
      },
      { channelId: cid('B'), videoId: null, watchedAt: GEN - 3 * DAY, isShorts: false, title: 'y' },
    ],
    channels: {
      [cid('A')]: {
        found: true,
        thumbnailUrl: 'https://yt3.ggpht.com/a',
        subscriberCount: 1234,
        handle: '@a',
        description: 'about A',
        recentUploads: [{ id: 'v1', title: 'new', publishedAt: GEN - DAY, viewCount: 7 }],
        lastUploadAt: GEN - 2 * DAY,
        uploads90d: 5,
        uploads365d: 20,
        fetchedAt: GEN,
      },
      [cid('B')]: { found: false, fetchedAt: GEN },
    },
    videoDurations: { a1aaaaaaaaa: 300 },
    enrichment: {
      enabled: true,
      complete: true,
      pendingChannels: 0,
      pendingVideos: 0,
      unitsUsedToday: 3,
    },
    ...over,
  }
}

describe('fetchAnalysis', () => {
  it('validates version and shape', async () => {
    expect((await fetchAnalysis((async () => json(analysis())) as typeof fetch))?.id).toBe('an-1')
    expect(await fetchAnalysis((async () => json({ version: 2 })) as typeof fetch)).toBeNull()
    expect(await fetchAnalysis((async () => json({}, 404)) as typeof fetch)).toBeNull()
    expect(
      await fetchAnalysis((async () => json({ version: 1, id: 'x' })) as typeof fetch),
    ).toBeNull()
  })
})

describe('importAnalysis', () => {
  beforeEach(async () => {
    await clearAll()
  })

  it('stores enriched channels, meta, events and channelInfo', async () => {
    const meta = await importAnalysis(
      analysis(),
      { thresholds: DEFAULT_SETTINGS.thresholds },
      null,
      0,
    )
    expect(meta.origin).toBe('server')
    const loaded = await loadImport()
    expect(loaded?.meta.analysisId).toBe('an-1')
    expect(loaded?.meta.origin).toBe('server')
    expect(loaded?.meta.analysisSource).toBe('takeout.zip')
    expect(loaded?.meta.enrichment?.complete).toBe(true)
    const a = loaded!.channels.find((c) => c.channelId === cid('A'))!
    expect(a.stats.watchTimeSec).toBe(600)
    expect(a.activity?.uploads365d).toBe(20)
    const b = loaded!.channels.find((c) => c.channelId === cid('B'))!
    expect(b.activity).toBeUndefined()
    expect(await loadEvents()).toHaveLength(3)

    const db = await getDb()
    const infoA = await db.get('channelInfo', cid('A'))
    expect(infoA).toMatchObject({
      thumbnailUrl: 'https://yt3.ggpht.com/a',
      subscriberCount: 1234,
      handle: '@a',
      description: 'about A',
      recentUploads: [{ id: 'v1', title: 'new', publishedAt: GEN - DAY, viewCount: 7 }],
    })
    expect((await db.get('channelInfo', cid('B')))?.found).toBe(false)
  })

  it('takes oauthClientId from the server config, which wins over a stored one', async () => {
    const cfg = { oauthClientId: 'test-client.apps.googleusercontent.com', hasApiKey: true }
    const th = { thresholds: DEFAULT_SETTINGS.thresholds }
    await importAnalysis(analysis(), th, cfg, 0)
    expect((await getSettings()).oauthClientId).toBe(cfg.oauthClientId)

    await putSettings({
      ...(await getSettings()),
      oauthClientId: 'mine.apps.googleusercontent.com',
    })
    await importAnalysis(analysis({ id: 'an-2' }), th, cfg, 0)
    expect((await getSettings()).oauthClientId).toBe(cfg.oauthClientId)
    // An empty server value leaves the stored one alone.
    await importAnalysis(analysis({ id: 'an-3' }), th, { ...cfg, oauthClientId: ' ' }, 0)
    expect((await getSettings()).oauthClientId).toBe(cfg.oauthClientId)
    expect((await getSettings()).apiKey).toBe('')
  })
})

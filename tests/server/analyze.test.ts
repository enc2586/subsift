import { copyFile, mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Analysis } from '../../src/lib/analysis.ts'
import { composeAnalysis, discoverInputs, readAnalysis, runFull } from '../../server/analyze.ts'
import { DEFAULT_CONFIG, loadConfig, makePaths, parseConfig } from '../../server/config.ts'
import type { Config } from '../../server/config.ts'

const FIX = path.resolve(import.meta.dirname, '../fixtures')
const expected = JSON.parse(await readFile(path.join(FIX, 'expected.json'), 'utf8')) as Record<
  string,
  number
>

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'subsift-an-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

async function touch(name: string, mtimeSec: number, content = 'x') {
  const p = path.join(dir, name)
  await writeFile(p, content)
  await utimes(p, mtimeSec, mtimeSec)
}

describe('config', () => {
  it('missing file = defaults, invalid JSON = Korean error', async () => {
    expect(await loadConfig(path.join(dir, 'none.json'))).toEqual(DEFAULT_CONFIG)
    await writeFile(path.join(dir, 'bad.json'), '{ nope')
    await expect(loadConfig(path.join(dir, 'bad.json'))).rejects.toThrow(/올바른 JSON/)
  })
  it('validates fields', () => {
    expect(parseConfig({ port: 0, includeMusic: true, allowedHosts: ['A.example'] })).toMatchObject(
      {
        port: 0,
        includeMusic: true,
        allowedHosts: ['a.example'],
      },
    )
    expect(() => parseConfig({ dailyQuota: 'many' })).toThrow(/dailyQuota/)
    expect(() => parseConfig([])).toThrow(/JSON 객체/)
  })
})

describe('discoverInputs', () => {
  it('picks the newest archive', async () => {
    await touch('old.zip', 1000)
    await touch('new.tgz', 2000)
    const f = await discoverInputs(dir)
    expect(f?.files.map((x) => x.name)).toEqual(['new.tgz'])
  })
  it('groups split parts of the newest export', async () => {
    await touch('takeout-20261101T000000Z-001.zip', 1000)
    await touch('takeout-20261211T000000Z-002.zip', 2001)
    await touch('takeout-20261211T000000Z-001.zip', 2000)
    await touch('takeout-20261211T000000Z-003.zip', 2002)
    const f = await discoverInputs(dir)
    expect(f?.kind).toBe('archive')
    expect(f?.files.map((x) => x.name)).toEqual([
      'takeout-20261211T000000Z-001.zip',
      'takeout-20261211T000000Z-002.zip',
      'takeout-20261211T000000Z-003.zip',
    ])
  })
  it('ignores hidden files and partial downloads', async () => {
    await touch('.DS_Store.zip', 5000)
    await touch('takeout-1.zip.crdownload', 5000)
    await touch('takeout-2.zip.part', 5000)
    await touch('a.zip.download', 5000)
    expect(await discoverInputs(dir)).toBeNull()
    await touch('real.zip', 100)
    expect((await discoverInputs(dir))?.files.map((x) => x.name)).toEqual(['real.zip'])
  })
  it('accepts loose files only without an archive', async () => {
    await touch('watch-history.json', 1)
    await touch('subscriptions.csv', 1)
    await touch('notes.txt', 1)
    const f = await discoverInputs(dir)
    expect(f?.kind).toBe('loose')
    expect(f?.files.map((x) => x.name)).toEqual(['subscriptions.csv', 'watch-history.json'])
    await touch('t.zip', 1)
    expect((await discoverInputs(dir))?.kind).toBe('archive')
  })
  it('returns null for a missing inbox', async () => {
    expect(await discoverInputs(path.join(dir, 'nope'))).toBeNull()
  })
})

describe('runFull', () => {
  it('analyzes a Takeout archive and writes the gz file', async () => {
    const config: Config = { ...DEFAULT_CONFIG, inbox: 'inbox', includeMusic: false }
    const paths = makePaths(dir, config)
    await mkdir(paths.inbox)
    await copyFile(path.join(FIX, 'takeout-ko.zip'), path.join(paths.inbox, 'takeout-ko.zip'))
    const percents: number[] = []
    const a = await runFull({ config, paths }, (r) => {
      if (r.percent !== undefined) percents.push(r.percent)
    })
    expect(percents.length).toBeGreaterThan(0)
    expect(a.counts.total).toBe(expected.total)
    expect(a.counts.kept).toBe(expected.kept)
    expect(a.counts.ads).toBe(expected.ads)
    expect(a.counts.nonWatch).toBe(expected.nonWatch)
    expect(a.counts.unknownChannel).toBe(expected.unknownChannel)
    expect(a.subscriptions).toHaveLength(expected.subscriptions)
    expect(a.events).toHaveLength(expected.kept)
    expect(a.source.name).toBe('takeout-ko.zip')
    expect(a.source.size).toBeGreaterThan(0)
    expect(a.enrichment).toMatchObject({ enabled: false, complete: false })
    const disk = JSON.parse(
      gunzipSync(await readFile(paths.analysisFile)).toString('utf8'),
    ) as Analysis
    expect(disk.id).toBe(a.id)
    expect((await readAnalysis(paths))?.id).toBe(a.id)
  })

  it('fails with a Korean message when the inbox is empty', async () => {
    const config: Config = { ...DEFAULT_CONFIG, inbox: 'inbox' }
    await expect(runFull({ config, paths: makePaths(dir, config) })).rejects.toThrow(
      /Takeout 파일이 없습니다/,
    )
  })
})

describe('composeAnalysis', () => {
  it('changes the id when enrichment adds data', () => {
    const core = {
      source: { name: 'a.zip', size: 1, modifiedAt: 2 },
      historyFormat: 'json' as const,
      counts: { total: 1, kept: 1, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0 },
      sources: { history: null, subscriptions: null },
      notes: [],
      includeMusic: false,
      subscriptions: [{ channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', url: 'u', title: 't' }],
      events: [
        {
          videoId: 'vvvvvvvvvvv',
          channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
          watchedAt: 1,
          isShorts: false,
          title: 't',
        },
      ],
    }
    const config = { ...DEFAULT_CONFIG, apiKey: 'test-key' }
    const empty = {
      version: 1 as const,
      channels: {},
      videos: {},
      quota: { day: '2026-12-12', units: 0 },
    }
    const full = { ...empty, videos: { vvvvvvvvvvv: { d: 60, at: 1 } } }
    const a = composeAnalysis(core, empty, config, 10)
    const b = composeAnalysis(core, full, config, 20)
    expect(a.id).not.toBe(b.id)
    expect(b.videoDurations).toEqual({ vvvvvvvvvvv: 60 })
    expect(a.enrichment.pendingVideos).toBe(1)
    expect(composeAnalysis(core, empty, config, 99).id).toBe(a.id)
  })
})

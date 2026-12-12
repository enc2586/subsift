import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Analysis, ServerConfig, ServerStatus } from '../src/lib/analysis'

const ORIGIN = 'http://localhost:4173'
const ALLOWED = new Set([ORIGIN, 'https://yt3.ggpht.com'])
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)
const DAY = 86_400_000
const GEN = Date.now()
const cid = (c: string) => 'UC' + c.repeat(22)

const test = base.extend<{ requests: string[] }>({
  requests: [
    async ({ context, page }, use) => {
      void page
      const urls: string[] = []
      context.on('request', (r) => urls.push(r.url()))
      await use(urls)
      const external = urls.filter(
        (u) => !/^(data|blob|about):/.test(u) && !ALLOWED.has(new URL(u).origin),
      )
      expect(external, 'external network requests').toEqual([])
    },
    { auto: true },
  ],
})

/** A: frequent, B: rare + channel inactive for 2 years, C: never, D: stale, E: neutral. */
function makeAnalysis(over: Partial<Analysis> = {}): Analysis {
  const ev = (c: string, ago: number, v: string | null) => ({
    channelId: cid(c),
    videoId: v,
    watchedAt: GEN - ago * DAY,
    isShorts: false,
    title: `영상 ${c}${ago}`,
  })
  const events = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((d) => ev('A', d, 'aaaaaaaaaa' + d)),
    ev('B', 20, 'bbbbbbbbbbb'),
    ev('D', 400, null),
    ...[100, 101, 102, 103].map((d) => ev('E', d, null)),
  ]
  const durations: Record<string, number | null> = { bbbbbbbbbbb: 3600 }
  for (let d = 1; d <= 8; d++) durations['aaaaaaaaaa' + d] = 600
  return {
    version: 1,
    id: 'an-1',
    generatedAt: GEN,
    source: { name: 'takeout-fake.zip', size: 10, modifiedAt: GEN },
    historyFormat: 'html',
    counts: {
      total: events.length,
      kept: events.length,
      ads: 0,
      music: 0,
      nonWatch: 0,
      unknownChannel: 0,
    },
    sources: { history: 'history.html', subscriptions: 'subscriptions.csv' },
    notes: [],
    includeMusic: false,
    subscriptions: ['A', 'B', 'C', 'D', 'E'].map((c) => ({
      channelId: cid(c),
      title: `채널 ${c}`,
      url: `https://www.youtube.com/channel/${cid(c)}`,
    })),
    events,
    channels: {
      [cid('A')]: {
        found: true,
        thumbnailUrl: 'https://yt3.ggpht.com/a',
        subscriberCount: 4321,
        lastUploadAt: GEN - 2 * DAY,
        uploads90d: 10,
        uploads365d: 40,
        fetchedAt: GEN,
      },
      [cid('B')]: {
        found: true,
        lastUploadAt: GEN - 730 * DAY,
        uploads90d: 0,
        uploads365d: 0,
        fetchedAt: GEN,
      },
      [cid('C')]: {
        found: true,
        lastUploadAt: GEN - DAY,
        uploads90d: 3,
        uploads365d: 9,
        fetchedAt: GEN,
      },
      [cid('D')]: {
        found: true,
        lastUploadAt: GEN - DAY,
        uploads90d: 3,
        uploads365d: 9,
        fetchedAt: GEN,
      },
      [cid('E')]: {
        found: true,
        lastUploadAt: GEN - DAY,
        uploads90d: 3,
        uploads365d: 9,
        fetchedAt: GEN,
      },
    },
    videoDurations: durations,
    enrichment: {
      enabled: true,
      complete: true,
      pendingChannels: 0,
      pendingVideos: 0,
      unitsUsedToday: 4,
    },
    ...over,
  }
}

interface Mock {
  status: ServerStatus
  analysis: Analysis | null
  config: ServerConfig
}

function readyStatus(a: Analysis): ServerStatus {
  return {
    version: 1,
    state: 'idle',
    analysis: {
      id: a.id,
      generatedAt: a.generatedAt,
      sourceName: a.source.name,
      enrichment: a.enrichment,
    },
    inboxHasTakeout: true,
    inbox: 'private/inbox',
  }
}

async function mockServer(page: Page, mock: Mock) {
  await page.route('**/api/status', (r) =>
    r.fulfill({ contentType: 'application/json', json: mock.status }),
  )
  await page.route('**/api/config', (r) =>
    r.fulfill({ contentType: 'application/json', json: mock.config }),
  )
  await page.route('**/api/analysis', (r) =>
    mock.analysis
      ? r.fulfill({ contentType: 'application/json', json: mock.analysis })
      : r.fulfill({ status: 404, contentType: 'application/json', json: { error: 'none' } }),
  )
  await page.route('https://yt3.ggpht.com/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: PNG }),
  )
}

const row = (page: Page, label: string) =>
  page.locator('li', { has: page.locator('.label', { hasText: label }) })

test('server analysis is imported automatically and enriches the cards', async ({ page }) => {
  const a = makeAnalysis()
  await mockServer(page, {
    status: readyStatus(a),
    analysis: a,
    config: { oauthClientId: 'test-client.apps.googleusercontent.com', hasApiKey: true },
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '구독 5개' })).toBeVisible()
  await expect(row(page, '채널 활동 중단').locator('.num')).toHaveText('1')
  await expect(row(page, '본 적 없음').locator('.num')).toHaveText('1')
  await expect(page.getByText('Mac에서 분석: takeout-fake.zip')).toBeVisible()
  await expect(page.getByText('영상 길이·채널 활동 분석 완료')).toBeVisible()
  await expect(page.getByText('새 분석 결과가 있습니다')).toHaveCount(0)

  await page.getByRole('button', { name: '시작하기' }).click()
  // Order: never (C), stale (D), inactive (B).
  const top = page.locator('[data-top]')
  await expect(top.locator('.title')).toHaveText('채널 C')
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 D')
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 B')
  await expect(top).toContainText('채널 활동 중단')
  await expect(top).toContainText('약 1시간 시청')
  await expect(top).toContainText('마지막 업로드 2년 전')
  // The card must not be clipped.
  const card = await top.locator('article').boundingBox()
  const sec = await top.locator('.secondary').boundingBox()
  expect(card && sec && sec.y + sec.height <= card.y + card.height).toBe(true)

  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 E')
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 A')
  await expect(top.locator('img')).toBeVisible()
  await expect(top).toContainText('구독자 4,321명')
  await expect(top).toContainText('약 1시간 20분 시청')
})

test('analysis in progress: inbox hint, progress, then automatic import', async ({ page }) => {
  const a = makeAnalysis()
  const mock: Mock = {
    status: {
      version: 1,
      state: 'idle',
      analysis: null,
      inboxHasTakeout: false,
      inbox: 'private/inbox',
    },
    analysis: null,
    config: { oauthClientId: '', hasApiKey: true },
  }
  await mockServer(page, mock)
  await page.goto('/')
  await expect(
    page.getByText('폴더에 Takeout 파일(.zip/.tgz)을 넣으면 자동으로 분석합니다'),
  ).toBeVisible()
  await expect(page.locator('code')).toHaveText('private/inbox')
  await expect(page.getByText('분석은 내 Mac 안에서만 합니다')).toBeVisible()
  await expect(page.locator('input[type=file]').first()).toBeAttached()

  mock.status = {
    ...mock.status,
    state: 'analyzing',
    inboxHasTakeout: true,
    message: '시청 기록 분석 중',
    percent: 40,
  }
  await expect(page.getByText('시청 기록 분석 중')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('40%')).toBeVisible()

  mock.analysis = a
  mock.status = readyStatus(a)
  await expect(page.getByRole('heading', { name: '구독 5개' })).toBeVisible({ timeout: 10_000 })
})

test('stored data + new analysis id: banner, load keeps decisions', async ({ page }) => {
  const a = makeAnalysis({
    enrichment: {
      enabled: true,
      complete: false,
      pendingChannels: 2,
      pendingVideos: 7,
      unitsUsedToday: 9999,
      error: undefined,
    },
  })
  const mock: Mock = {
    status: readyStatus(a),
    analysis: a,
    config: { oauthClientId: '', hasApiKey: true },
  }
  await mockServer(page, mock)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '구독 5개' })).toBeVisible()
  await expect(
    page.getByText(
      '영상 길이 7개·채널 2개는 할당량 때문에 아직 못 받았습니다. 자동으로 이어서 받습니다.',
    ),
  ).toBeVisible()

  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(page.locator('[data-top]')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.fraction')).toContainText('1 / 5')

  const b = makeAnalysis({ id: 'an-2' })
  mock.analysis = b
  mock.status = readyStatus(b)
  await page.goto('/#summary')
  await page.reload()
  await expect(page.getByText('새 분석 결과가 있습니다')).toBeVisible()
  await expect(page.getByText('1 / 5 완료')).toBeVisible()
  await page.getByRole('button', { name: '불러오기', exact: true }).click()
  await expect(page.getByText('새 분석 결과가 있습니다')).toHaveCount(0)
  await expect(page.getByText('영상 길이·채널 활동 분석 완료')).toBeVisible()
  await expect(page.getByText('1 / 5 완료')).toBeVisible()
})

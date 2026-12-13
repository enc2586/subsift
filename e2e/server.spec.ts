import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Analysis, ServerConfig, ServerStatus } from '../src/lib/analysis'
import { startAll } from './plan'
import { ORIGIN } from './ports'

const ALLOWED = new Set([ORIGIN, 'https://yt3.ggpht.com', 'https://i.ytimg.com'])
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
        handle: '@channel-a',
        description: '채널 A 소개 <b>태그 아님</b>\n둘째 줄',
        recentUploads: [
          {
            id: 'upA-000001',
            title: '최근 영상 하나',
            publishedAt: Date.now() - 3 * DAY,
            thumbnailUrl: 'https://i.ytimg.com/vi/upA-000001/mqdefault.jpg',
            viewCount: 12_345,
            durationSec: 754,
          },
          {
            id: 'upA-000002',
            title: '최근 영상 둘',
            publishedAt: Date.now() - 20 * DAY,
            thumbnailUrl: 'https://i.ytimg.com/vi/upA-000002/mqdefault.jpg',
          },
          { id: 'upA-000003', title: '최근 영상 셋', publishedAt: Date.now() - 30 * DAY },
          { id: 'upA-000004', title: '최근 영상 넷', publishedAt: Date.now() - 40 * DAY },
        ],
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
  await page.route('https://i.ytimg.com/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: PNG }),
  )
}

/** A group row on the plan screen (#plan), by its exact name. */
const planGroup = (page: Page, name: string) =>
  page.locator('li.group', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })

test('server mode hides the YouTube settings and takes the client ID from the server', async ({
  page,
}) => {
  const a = makeAnalysis()
  await mockServer(page, {
    status: readyStatus(a),
    analysis: a,
    config: { oauthClientId: 'test-client.apps.googleusercontent.com', hasApiKey: true },
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '구독 5개' })).toBeVisible()
  await page.getByRole('button', { name: '설정' }).click()
  await expect(page.getByRole('heading', { name: '카드 정리' })).toBeVisible()
  await expect(page.getByText('YouTube 연동')).toHaveCount(0)
  await expect(page.getByLabel('API 키')).toHaveCount(0)
})

test('server analysis is imported automatically and enriches the cards', async ({ page }) => {
  const a = makeAnalysis()
  await mockServer(page, {
    status: readyStatus(a),
    analysis: a,
    config: { oauthClientId: 'test-client.apps.googleusercontent.com', hasApiKey: true },
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '구독 5개' })).toBeVisible()
  await expect(page.getByText('영상 길이·채널 활동 분석 완료')).toBeVisible()
  await expect(page.getByText('새 분석 결과가 있어요')).toHaveCount(0)

  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(planGroup(page, '채널 활동 중단').locator('.count')).toHaveText('1개')
  await expect(planGroup(page, '본 적 없음').locator('.count')).toHaveText('1개')
  await page.goBack()
  await startAll(page)
  // Order: never (C), stale (D), inactive (B).
  const top = page.locator('[data-top]')
  await expect(top.locator('.title')).toHaveText('채널 C')
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 D')
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 B')
  await expect(top).toContainText('채널 활동 중단')
  await expect(top.locator('.dormant')).toHaveText('마지막 업로드가 2년 전인 채널')
  // Recommendation with numeric reasons.
  await expect(top.locator('.verdict')).toHaveText('구독 취소 추천')
  await expect(top.locator('.tiles [data-key="inactive"]')).toHaveClass(/bad/)
  await expect(top.locator('.tiles')).toContainText('2년째 없음')
  // Period tiles with watch time, and the channel's last upload.
  await expect(top.locator('.tiles')).toContainText('1시간')
  await expect(top.locator('.tiles')).toContainText('업로드 2년 전')
  // The card must not be clipped.
  const card = await top.locator('article').boundingBox()
  const tiles = await top.locator('.tiles').boundingBox()
  expect(card && tiles && tiles.y + tiles.height <= card.y + card.height).toBe(true)
  const chart = top.locator('.chart')
  if (await chart.isVisible()) {
    const box = await chart.boundingBox()
    expect(card && box && box.y + box.height <= card.y + card.height).toBe(true)
    // LayerChart also draws text through nested <svg> elements, which Playwright reads as images.
    const plotSvg = chart.locator('svg[role="img"]')
    await expect(plotSvg).toHaveAttribute('aria-label', /월별 시청/)
    // The plot is drawn, not just its legend: the card's flex layout once squashed it to 0px.
    const plot = await plotSvg.boundingBox()
    expect(plot && plot.height >= 32).toBe(true)
    expect(await chart.locator('.lc-bar').count()).toBeGreaterThan(0)
  }

  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 E')
  await expect(top.locator('.dormant')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(top.locator('.title')).toHaveText('채널 A')
  await expect(top.locator('.avatar img')).toBeVisible()
  await expect(top).toContainText('@channel-a')
  await expect(top).toContainText('4.3천명')
  await expect(top.locator('.tiles')).toContainText('1.3시간')
  await expect(top.locator('.verdict')).toHaveText('유지 추천')
  // Newest uploads: views, relative date, length. Hidden on short cards, never clipped.
  const uploads = top.locator('.uploads')
  await expect(uploads).toContainText('최근 영상 하나')
  await expect(uploads).toContainText('조회수 1.2만회 · 3일 전')
  await expect(uploads).toContainText('12:34')
  await expect(uploads).toContainText('2주 전')
  if (await uploads.isVisible()) {
    const box = await uploads.boundingBox()
    const cardBox = await top.locator('article').boundingBox()
    expect(box && cardBox && box.y + box.height <= cardBox.y + cardBox.height).toBe(true)
    await expect(uploads.locator('img').first()).toBeVisible()
  }

  // Detail sheet: full description and links to the uploads.
  await top.click()
  const dialog = page.getByRole('dialog')
  // Collapsed to one line with a "더보기" toggle; tapping expands, tapping again folds.
  const more = dialog.locator('button.desc')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(more).toContainText('더보기')
  const folded = (await more.boundingBox())?.height ?? 0
  // YouTube style: "… 더보기" follows the first line instead of sitting at the right edge.
  const tail = await more.locator('.desc-more').boundingBox()
  const whole = await more.boundingBox()
  expect(tail && whole && tail.x + tail.width < whole.x + whole.width * 0.8).toBe(true)
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog).toContainText('둘째 줄')
  expect((await more.boundingBox())?.height ?? 0).toBeGreaterThan(folded)
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(dialog.locator('.channel-avatar img')).toHaveAttribute(
    'src',
    'https://yt3.ggpht.com/a',
  )
  // Description is plain text, never HTML.
  await expect(dialog.locator('.desc b')).toHaveCount(0)
  await expect(dialog.locator('.verdict')).toContainText('유지 추천')
  await expect(dialog.locator('.verdict')).toContainText(/점수 \+\d/)
  await expect(dialog.locator('.yearly li')).not.toHaveCount(0)
  await expect(dialog.getByRole('link', { name: /최근 영상 하나/ })).toHaveAttribute(
    'href',
    'https://www.youtube.com/watch?v=upA-000001',
  )
  // Three uploads at first; "더보기" reveals the rest, then goes away.
  await expect(dialog.getByRole('link', { name: /최근 영상 넷/ })).toHaveCount(0)
  await dialog.getByRole('button', { name: '더보기', exact: true }).first().click()
  await expect(dialog.getByRole('link', { name: /최근 영상 넷/ })).toBeVisible()
  await page.keyboard.press('Escape')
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
    page.getByText('폴더에 Takeout 파일(.zip/.tgz)을 넣으면 자동으로 분석해요'),
  ).toBeVisible()
  await expect(page.locator('code')).toHaveText('private/inbox')
  await expect(page.getByText('시청 기록은 외부로 보내지 않아요')).toBeVisible()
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
      '영상 길이 7개·채널 2개는 할당량 때문에 아직 못 받았어요. 자동으로 이어서 받아요.',
    ),
  ).toBeVisible()

  await startAll(page)
  await expect(page.locator('[data-top]')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.fraction')).toContainText('1 / 5')

  const b = makeAnalysis({ id: 'an-2' })
  mock.analysis = b
  mock.status = readyStatus(b)
  await page.goto('/#summary')
  await page.reload()
  await expect(page.getByText('새 분석 결과가 있어요')).toBeVisible()
  await expect(page.getByText('1 / 5 완료')).toBeVisible()
  await page.getByRole('button', { name: '불러오기', exact: true }).click()
  await expect(page.getByText('새 분석 결과가 있어요')).toHaveCount(0)
  await expect(page.getByText('영상 길이·채널 활동 분석 완료')).toBeVisible()
  await expect(page.getByText('1 / 5 완료')).toBeVisible()
})

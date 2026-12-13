import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAll } from './plan'
import { ORIGIN } from './ports'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)

// The app itself, channel avatars, and video thumbnails of watched videos (i.ytimg.com).
const ALLOWED = new Set([ORIGIN, 'https://yt3.ggpht.com', 'https://i.ytimg.com'])

/** Stands in for the hosted server (cloud/): config, channel and video lookups. */
async function mockCloud(page: Page, extra: Record<string, unknown> = {}) {
  const bodies: unknown[] = []
  await page.route('**/api/v1/config', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        enrichment: true,
        oauthClientId: '',
        ads: { enabled: false, provider: 'none', client: '', frameOrigin: '', slots: {} },
        ...extra,
      }),
    }),
  )
  await page.route('**/api/v1/channels', async (route) => {
    const body = route.request().postDataJSON() as { ids: string[] }
    bodies.push(body)
    const now = Date.now()
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        channels: Object.fromEntries(
          body.ids.map((id) => [
            id,
            {
              found: true,
              thumbnailUrl: `https://yt3.ggpht.com/${id}=s240`,
              subscriberCount: 12345,
              recentUploads: [],
              lastUploadAt: now - 86_400_000,
              uploads90d: 3,
              uploads365d: 20,
              fetchedAt: now,
            },
          ]),
        ),
        pending: [],
      }),
    })
  })
  await page.route('**/api/v1/videos', async (route) => {
    const body = route.request().postDataJSON() as { ids: string[] }
    bodies.push(body)
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        durations: Object.fromEntries(body.ids.map((id) => [id, 600])),
        pending: [],
      }),
    })
  })
  await page.route('https://yt3.ggpht.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG }),
  )
  await page.route('https://i.ytimg.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG }),
  )
  return bodies
}

test('hosted: lookups send only IDs, cards get thumbnails, only allowed origins', async ({
  page,
  context,
}) => {
  const origins: string[] = []
  context.on('request', (r) => {
    if (!/^(data|blob|about):/.test(r.url())) origins.push(new URL(r.url()).origin)
  })
  const bodies = await mockCloud(page)
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await expect.poll(() => bodies.length).toBeGreaterThanOrEqual(2)
  for (const b of bodies) {
    expect(Object.keys(b as object)).toEqual(['ids'])
    for (const id of (b as { ids: string[] }).ids) expect(id).toMatch(/^[A-Za-z0-9_-]{11,24}$/)
  }

  await page.getByRole('button', { name: '설정' }).click()
  await expect(page.getByLabel('API 키')).toHaveCount(0)
  await page.getByRole('button', { name: '돌아가기' }).click()

  await startAll(page)
  const card = page.locator('[data-top]')
  await expect(card.locator('img')).toBeVisible()
  await expect(card.getByText('1.2만명')).toBeVisible()
  // No Google API calls from the browser: lookups go through the hosted server only.
  expect([...new Set(origins)].filter((o) => !ALLOWED.has(o))).toEqual([])
})

test('hosted: the welcome links to the privacy notes', async ({ page }) => {
  await mockCloud(page)
  await page.goto('/')
  await page.getByRole('button', { name: /이 기기에서만 열어요/ }).click()
  await expect(page.getByRole('heading', { name: '서버가 받는 것' })).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()
})

test('hosted without OAuth: manual steps, a reversible checklist and the support link', async ({
  page,
}) => {
  await mockCloud(page, { supportUrl: 'https://example.com/tip' })
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
  const guide = page.getByRole('button', { name: '알겠어요' })
  if (await guide.isVisible()) await guide.click()
  for (let i = 0; i < 2; i++) {
    const title = await page.locator('[data-top] .title').textContent()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('[data-top] .title')).not.toHaveText(title ?? '')
  }
  await page.goto('/#result')
  await expect(page.getByRole('heading', { name: 'YouTube에서 구독 취소하는 법' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0)
  const done = page.getByRole('button', { name: '취소했어요' }).first()
  await done.click()
  await expect(done).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('2개 중 1개 취소함')).toBeVisible()
  // Survives a reload (once the write has landed), and can be taken back.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('subsift')
            open.onsuccess = () => {
              const get = open.result
                .transaction('settings')
                .objectStore('settings')
                .get('settings')
              get.onsuccess = () => {
                resolve((get.result?.manualDone ?? []).length)
                open.result.close()
              }
            }
          }),
      ),
    )
    .toBe(1)
  await page.reload()
  await expect(page.getByText('2개 중 1개 취소함')).toBeVisible()
  await page.getByRole('button', { name: '취소했어요', pressed: true }).click()
  await expect(page.getByText('2개 중 1개 취소함')).toHaveCount(0)
  // Sharing carries counts and the address only, never channel names.
  await page.evaluate(() => {
    ;(window as unknown as { shared: unknown[] }).shared = []
    navigator.share = async (d?: ShareData) => {
      ;(window as unknown as { shared: unknown[] }).shared.push(d)
    }
  })
  await page.getByRole('button', { name: '친구에게 알려 주기' }).click()
  const shared = (await page.evaluate(
    () => (window as unknown as { shared: ShareData[] }).shared,
  )) as ShareData[]
  expect(shared).toHaveLength(1)
  expect(shared[0].text).toContain('2개를 정리했어요')
  expect(shared[0].url).not.toContain('#')
  expect(shared[0].text).not.toMatch(/채널/)
  await expect(page.getByRole('link', { name: '도움이 됐다면 후원하기' })).toHaveAttribute(
    'href',
    'https://example.com/tip',
  )
})

const DAY = 86_400_000
const cid = (c: string) => 'UC' + c.repeat(22)
const planGroup = (page: Page, name: string) =>
  page.locator('li.group', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })

/**
 * A small Takeout as loose files. A: frequent, B: rare + channel inactive for 2 years, C: never,
 * D: stale, E: neutral.
 */
function smallTakeout(now: number) {
  const ev = (c: string, ago: number, v: string) => ({
    header: 'YouTube',
    title: `영상 ${c}${ago} 을(를) 시청했습니다.`,
    titleUrl: `https://www.youtube.com/watch?v=${v}`,
    subtitles: [{ name: `채널 ${c}`, url: `https://www.youtube.com/channel/${cid(c)}` }],
    time: new Date(now - ago * DAY).toISOString(),
    products: ['YouTube'],
  })
  const history = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((d) => ev('A', d, 'aaaaaaaaaa' + d)),
    ev('B', 20, 'bbbbbbbbbbb'),
    ev('D', 400, 'ddddddddddd'),
    ...[100, 101, 102, 103].map((d) => ev('E', d, 'eeeeeeee' + d)),
  ]
  const csv = [
    '채널 ID,채널 URL,채널 제목',
    ...['A', 'B', 'C', 'D', 'E'].map(
      (c) => `${cid(c)},http://www.youtube.com/channel/${cid(c)},채널 ${c}`,
    ),
  ].join('\n')
  return [
    {
      name: 'watch-history.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(history)),
    },
    { name: 'subscriptions.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) },
  ]
}

/** What cloud/ returns for the small Takeout's channels and videos. */
function smallLookups(now: number) {
  const active = { found: true, lastUploadAt: now - DAY, uploads90d: 3, uploads365d: 9 }
  const channels: Record<string, Record<string, unknown>> = {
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
          publishedAt: now - 3 * DAY,
          thumbnailUrl: 'https://i.ytimg.com/vi/upA-000001/mqdefault.jpg',
          viewCount: 12_345,
          durationSec: 754,
        },
        {
          id: 'upA-000002',
          title: '최근 영상 둘',
          publishedAt: now - 20 * DAY,
          thumbnailUrl: 'https://i.ytimg.com/vi/upA-000002/mqdefault.jpg',
        },
        { id: 'upA-000003', title: '최근 영상 셋', publishedAt: now - 30 * DAY },
        { id: 'upA-000004', title: '최근 영상 넷', publishedAt: now - 40 * DAY },
      ],
      lastUploadAt: now - 2 * DAY,
      uploads90d: 10,
      uploads365d: 40,
    },
    [cid('B')]: { found: true, lastUploadAt: now - 730 * DAY, uploads90d: 0, uploads365d: 0 },
    [cid('C')]: active,
    [cid('D')]: active,
    [cid('E')]: active,
  }
  const durations: Record<string, number | null> = { bbbbbbbbbbb: 3600 }
  for (let d = 1; d <= 8; d++) durations['aaaaaaaaaa' + d] = 600
  return { channels, durations }
}

test('hosted: enriched cards show activity, watch time, uploads and the detail sheet', async ({
  page,
  context,
}) => {
  const origins: string[] = []
  context.on('request', (r) => {
    if (!/^(data|blob|about):/.test(r.url())) origins.push(new URL(r.url()).origin)
  })
  const now = Date.now()
  const { channels, durations } = smallLookups(now)
  await mockCloud(page)
  // Registered after mockCloud, so these win for the lookups.
  await page.route('**/api/v1/channels', async (route) => {
    const { ids } = route.request().postDataJSON() as { ids: string[] }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        channels: Object.fromEntries(
          ids.map((id) => [id, { ...(channels[id] ?? { found: false }), fetchedAt: now }]),
        ),
        pending: [],
      }),
    })
  })
  await page.route('**/api/v1/videos', async (route) => {
    const { ids } = route.request().postDataJSON() as { ids: string[] }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        durations: Object.fromEntries(ids.map((id) => [id, durations[id] ?? null])),
        pending: [],
      }),
    })
  })

  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(smallTakeout(now))
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await expect(page.getByText('5개 구독이 기다려요')).toBeVisible()

  // The plan updates once the lookups are in.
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
  expect([...new Set(origins)].filter((o) => !ALLOWED.has(o))).toEqual([])
})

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

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)

/** Stands in for the hosted server (cloud/): config, channel and video lookups. */
async function mockCloud(page: Page) {
  const bodies: unknown[] = []
  await page.route('**/api/v1/config', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        enrichment: true,
        oauthClientId: '',
        ads: { enabled: false, provider: 'none', client: '', frameOrigin: '', slots: {} },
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
  return bodies
}

test('hosted: lookups send only IDs, cards get thumbnails, key fields are hidden', async ({
  page,
}) => {
  const bodies = await mockCloud(page)
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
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

  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(page.locator('[data-top] img')).toBeVisible()
})

test('hosted: the welcome links to the privacy notes', async ({ page }) => {
  await mockCloud(page)
  await page.goto('/')
  await page.getByRole('button', { name: /이 기기에서만 열어요/ }).click()
  await expect(page.getByRole('heading', { name: '서버가 받는 것' })).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()
})

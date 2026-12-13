import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAll } from './plan'
import { ORIGIN } from './ports'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)

// Video thumbnails of watched videos (i.ytimg.com) appear once channel info exists.
const ALLOWED = new Set([
  ORIGIN,
  'https://www.googleapis.com',
  'https://yt3.ggpht.com',
  'https://i.ytimg.com',
])

/** Routes the Google endpoints; returns the list of channels.list request URLs. */
async function mockGoogle(page: Page, opts: { status?: number } = {}) {
  const channelCalls: URL[] = []
  await page.route('https://www.googleapis.com/youtube/v3/channels**', async (route) => {
    const url = new URL(route.request().url())
    channelCalls.push(url)
    if (opts.status) {
      await route.fulfill({
        status: opts.status,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: opts.status, message: 'x', errors: [{ reason: 'keyInvalid' }] },
        }),
      })
      return
    }
    const ids = (url.searchParams.get('id') ?? '').split(',')
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: ids.map((id) => ({
          id,
          snippet: { thumbnails: { medium: { url: `https://yt3.ggpht.com/${id}=s240` } } },
          statistics: { subscriberCount: '12345' },
        })),
      }),
    })
  })
  await page.route('https://yt3.ggpht.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG }),
  )
  await page.route('https://i.ytimg.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG }),
  )
  return channelCalls
}

test.describe('thumbnails (API key)', () => {
  test('fake key: thumbnail + subscriber count, one request, only allowed origins', async ({
    page,
    context,
  }) => {
    const origins: string[] = []
    context.on('request', (r) => {
      if (!/^(data|blob|about):/.test(r.url())) origins.push(new URL(r.url()).origin)
    })
    const calls = await mockGoogle(page)

    await page.goto('/#upload')
    await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
    await page.getByTestId('music-exclude').click()
    await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
      timeout: 30_000,
    })
    // No key yet: no Google traffic at all.
    expect(calls).toHaveLength(0)

    await page.getByRole('button', { name: '다음' }).click()
    await page.getByRole('button', { name: '설정' }).click()
    await page.getByLabel('API 키').fill('test-key')
    await page.getByRole('button', { name: '키 확인' }).click()
    await expect(page.getByText('키가 정상적으로 동작해요')).toBeVisible()
    await page.getByRole('button', { name: '적용' }).click()
    await page.getByRole('button', { name: '돌아가기' }).click()
    await startAll(page)

    const card = page.locator('[data-top]')
    await expect(card.locator('img')).toBeVisible()
    await expect(card.getByText('1.2만명')).toBeVisible()
    await expect.poll(() => calls.length).toBeGreaterThan(0)

    // 1 validation call (part=id) + ceil(40/50) = 1 batch call.
    const batches = calls.filter((u) => u.searchParams.get('part') === 'snippet,statistics')
    expect(batches).toHaveLength(1)
    expect(batches[0].searchParams.get('key')).toBe('test-key')
    expect(calls.filter((u) => u.searchParams.get('part') === 'id')).toHaveLength(1)
    expect(batches[0].searchParams.get('id')!.split(',').length).toBeLessThanOrEqual(50)

    expect([...new Set(origins)].filter((o) => !ALLOWED.has(o))).toEqual([])
  })

  test('invalid key: Korean error, deck still works with letter avatar', async ({ page }) => {
    await mockGoogle(page, { status: 400 })
    await page.goto('/#upload')
    await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
    await page.getByTestId('music-exclude').click()
    await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
      timeout: 30_000,
    })
    await page.getByRole('button', { name: '다음' }).click()
    await page.getByRole('button', { name: '설정' }).click()
    await page.getByLabel('API 키').fill('test-key')
    await page.getByRole('button', { name: '키 확인' }).click()
    await expect(page.getByText('API 키가 올바르지 않아요')).toBeVisible()
    await page.getByRole('button', { name: '돌아가기' }).click()
    await startAll(page)
    await expect(page.locator('[data-top] .title')).toBeVisible()
    await expect(page.locator('[data-top] img')).toHaveCount(0)
  })
})

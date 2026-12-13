/**
 * Settings → 앱 버전: shows the running build, finds a newer one on the server and installs it.
 * The dev server has no version.json, so the server's answer is mocked here.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname

async function openSettings(page: Page) {
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await page.getByRole('button', { name: '설정' }).click()
  await expect(page.getByRole('heading', { name: '앱 버전' })).toBeVisible()
}

const serve = (page: Page, status: number, body: unknown) =>
  page.route('**/version.json**', (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }),
  )

test('shows the running build and says when the server has nothing newer', async ({ page }) => {
  await openSettings(page)
  await expect(page.getByTestId('build')).toContainText(/\S+ · \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  // The dev server has no version.json: the check cannot tell.
  await expect(page.getByText('최신 버전을 확인하지 못했어요')).toBeVisible()
})

test('a different build on the server offers an update that reloads the app', async ({ page }) => {
  await serve(page, 200, { id: 'zzzzzzz-new', commit: 'zzzzzzz', builtAt: 4_102_444_800_000 })
  await openSettings(page)
  await expect(page.getByText(/새 버전이 있어요 \(zzzzzzz · 2100-/)).toBeVisible()

  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: '새 버전으로 업데이트' }).click()
  await reloaded
})

test('a build identical to the running one is reported as current', async ({ page }) => {
  await openSettings(page)
  const id = await page.evaluate(async () => {
    const path = '/src/lib/app-update.ts'
    return (await import(/* @vite-ignore */ path)).BUILD as unknown
  })
  await serve(page, 200, id)
  await page.getByRole('button', { name: '업데이트 확인' }).click()
  await expect(page.getByText('최신 버전이에요.')).toBeVisible()
})

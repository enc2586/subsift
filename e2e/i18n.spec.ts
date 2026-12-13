import { expect, test } from '@playwright/test'

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const KO_ZIP = `${FIXTURES}takeout-ko.zip`

test.describe('English browser', () => {
  test.use({ locale: 'en-US' })

  test('sees the English welcome and can switch to Korean there', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/#welcome$/)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Swipe away the')
    await expect(page.getByRole('button', { name: 'I already have a Takeout file' })).toBeVisible()

    // The small switch on the welcome screen.
    const pick = page.getByTestId('welcome-language')
    await expect(pick).toHaveValue('en')
    await pick.selectOption('ko')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('넘기면서 정리해요')

    // The choice is saved and wins over the browser language.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('넘기면서 정리해요')
  })

  test('a Korean Takeout still imports; the result reads in English', async ({ page }) => {
    await page.goto('/#upload')
    await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
    await page.getByTestId('music-exclude').click()
    await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible({
      timeout: 30_000,
    })
  })
})

test('switching language in Settings changes the UI without a reload', async ({ page }) => {
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await page.getByRole('button', { name: '설정' }).click()

  const select = page.getByTestId('language')
  await expect(select).toHaveValue('auto')
  // Mark the page: a reload would drop this.
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1))

  await select.selectOption('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByText('Display', { exact: true })).toBeVisible()
  await expect(page.getByText('화면', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1)

  // Back on the summary, other screens follow too.
  await page.getByRole('button', { name: 'Back' }).first().click()
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()

  // Persists across reloads; 'auto' follows the (Korean) browser again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByTestId('language').selectOption('auto')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
  await expect(page.getByText('화면', { exact: true })).toBeVisible()
})

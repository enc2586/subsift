/** Fullscreen is opt-in from the deck, and leaving the deck lets go of it. */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAll } from './plan'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname

const isFullscreen = (page: Page) => page.evaluate(() => !!document.fullscreenElement)

test('only the button turns it on; leaving the deck turns it off', async ({ page, hasTouch }) => {
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
  await expect(page.locator('[data-top]')).toBeVisible()
  expect(await isFullscreen(page)).toBe(false)

  // Touch screens get pointed at the button every time the deck is opened: a ring pulses on it.
  const ring = page.locator('.fs-ring')
  if (hasTouch) {
    // It waits for the swipe guide to be gone.
    await expect(ring).toBeHidden()
    await page.getByRole('button', { name: '알겠어요' }).click()
    await expect(ring).toBeVisible()
    await page.waitForTimeout(500) // let "guide seen" reach storage before the reload
    await page.reload()
    await expect(ring).toBeVisible()
    await page.keyboard.press('ArrowRight') // a decision puts it away
  }
  await expect(ring).toBeHidden()

  await page.getByRole('button', { name: '전체화면으로 보기' }).click()
  await expect.poll(() => isFullscreen(page)).toBe(true)
  await page.getByRole('button', { name: '전체화면 끄기' }).click()
  await expect.poll(() => isFullscreen(page)).toBe(false)
  await page.getByRole('button', { name: '전체화면으로 보기' }).click()
  await expect.poll(() => isFullscreen(page)).toBe(true)

  await page.goBack()
  await expect.poll(() => isFullscreen(page)).toBe(false)
})

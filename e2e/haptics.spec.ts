/** Haptics while dragging a card: a tick at the commit line, and another when it is crossed back. */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAll } from './plan'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname

async function startDeck(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { buzzes: number }
    w.buzzes = 0
    navigator.vibrate = () => (++w.buzzes, true)
  })
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
  await expect(page.locator('[data-top]')).toBeVisible()
}

const buzzes = (page: Page) => page.evaluate(() => (window as unknown as { buzzes: number }).buzzes)

/** The card starts at its centre; `frac` is the horizontal offset as a fraction of its width. */
async function slow(page: Page) {
  const box = (await page.locator('[data-top]').boundingBox())!
  const sx = box.x + box.width / 2
  const sy = box.y + box.height / 2
  const to = async (frac: number) => {
    await page.mouse.move(sx + box.width * frac, sy, { steps: 8 })
    await page.waitForTimeout(150) // slow: no fling
  }
  return { sx, sy, to }
}

test('ticks when the drag crosses the commit line and again when it comes back', async ({
  page,
}) => {
  await startDeck(page)
  const g = await slow(page)
  await page.mouse.move(g.sx, g.sy)
  await page.mouse.down()

  await g.to(0.15)
  expect(await buzzes(page)).toBe(0)
  await g.to(0.4)
  expect(await buzzes(page)).toBe(1)
  await g.to(0.45)
  expect(await buzzes(page)).toBe(1) // still past the line: quiet
  await g.to(0.1)
  expect(await buzzes(page)).toBe(2) // back across

  await g.to(0)
  await page.mouse.up()
  expect(await buzzes(page)).toBe(2) // released short of the line: nothing decided, no tick
})

test('a slow swipe that is released past the line ticks once, not again on release', async ({
  page,
}) => {
  await startDeck(page)
  const before = await page.locator('[data-top] .title').innerText()
  const g = await slow(page)
  await page.mouse.move(g.sx, g.sy)
  await page.mouse.down()
  await g.to(0.45)
  expect(await buzzes(page)).toBe(1)
  await page.mouse.up()
  await expect(page.locator('[data-top] .title')).not.toHaveText(before)
  expect(await buzzes(page)).toBe(1)
})

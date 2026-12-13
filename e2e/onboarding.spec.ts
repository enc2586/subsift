import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { ORIGIN } from './ports'

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const KO_ZIP = `${FIXTURES}takeout-ko.zip`
const expected = JSON.parse(readFileSync(`${FIXTURES}expected.json`, 'utf8')) as {
  subscriptions: number
}
const TAKEOUT_URL = 'https://takeout.google.com/settings/takeout/custom/youtube'

// ---- helpers --------------------------------------------------------------------------------

const progressbar = (page: Page) => page.getByRole('progressbar', { name: '가이드 진행' })
const currentTitle = (page: Page) => page.locator('.page:not([inert]) h1')

async function expectStep(page: Page, n: number, title: string) {
  await expect(progressbar(page)).toHaveAttribute('aria-valuenow', String(n))
  await expect(currentTitle(page)).toHaveText(title)
}

/** Waits until the pager track rests exactly on the current step (no spring in flight). */
async function expectSettled(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const vp = document.querySelector<HTMLElement>('.viewport')!
        const tr = document.querySelector<HTMLElement>('.track')!
        const bar = document.querySelector<HTMLElement>('[role=progressbar]')!
        const index = Number(bar.getAttribute('aria-valuenow')) - 1
        const x = new DOMMatrix(getComputedStyle(tr).transform).m41
        return Math.abs(x / vp.clientWidth + index) < 0.01
      }),
    )
    .toBe(true)
}

/**
 * A horizontal drag across the guide (fraction of its width; negative = toward the next step).
 * `hold` ms of stillness before release makes it a slow drag judged on distance alone.
 */
async function swipe(page: Page, frac: number, { steps = 12, hold = 120 } = {}) {
  const box = await page.locator('.viewport').boundingBox()
  if (!box) throw new Error('no guide')
  const sx = box.x + box.width / 2
  const sy = box.y + 120
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + (box.width * frac * i) / steps, sy)
    await page.waitForTimeout(16)
  }
  if (hold) await page.waitForTimeout(hold)
  await page.mouse.up()
}

/**
 * A quick, short flick toward the next step, timed inside the page (frame-spaced moves, release
 * right after the last one) so test-runner latency can't turn it into a slow drag.
 */
async function flick(page: Page, frac: number) {
  await page.evaluate(async (frac) => {
    const vp = document.querySelector<HTMLElement>('.viewport')!
    const r = vp.getBoundingClientRect()
    const x0 = r.left + r.width / 2
    const y = r.top + 120
    const fire = (type: string, x: number) =>
      vp.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 7,
          isPrimary: true,
          button: 0,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
        }),
      )
    const frame = () => new Promise((res) => setTimeout(res, 16))
    fire('pointerdown', x0)
    for (let i = 1; i <= 5; i++) {
      await frame()
      fire('pointermove', x0 + (r.width * frac * i) / 5)
    }
    fire('pointerup', x0 + r.width * frac)
  }, frac)
}

async function overflowX(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
}

/**
 * The welcome demo throws cards past the edge every phase. Steps its CSS animations through a whole
 * loop instead of waiting for it, and returns the widest overflow seen.
 */
async function loopOverflowX(page: Page): Promise<number> {
  await page.waitForFunction(() => document.getAnimations().length > 0)
  return page.evaluate(() => {
    const animations = document.getAnimations()
    const loop = Math.max(...animations.map((a) => Number(a.effect!.getTiming().duration)))
    const root = document.documentElement
    let worst = 0
    for (const a of animations) a.pause()
    for (let t = 0; t < loop; t += 100) {
      for (const a of animations) a.currentTime = t
      worst = Math.max(worst, root.scrollWidth - root.clientWidth)
    }
    return worst
  })
}

// ---- tests ----------------------------------------------------------------------------------

test('welcome → guide (buttons and swipes) → upload → summary', async ({ page, context }) => {
  const urls: string[] = []
  context.on('request', (r) => urls.push(r.url()))

  await page.goto('/')
  await expect(page).toHaveURL(/#welcome$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('넘기면서 정리해요')
  await expect(page.getByText('시청 기록 파일은 이 기기에서만 열어요')).toBeVisible()
  // One primary action on the screen.
  await expect(page.locator('[data-slot=button][data-variant=default]')).toHaveCount(1)

  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(page).toHaveURL(/#guide$/)
  await expectStep(page, 1, 'Google 테이크아웃 열기')
  const open = page.getByRole('link', { name: '테이크아웃 열기' })
  await expect(open).toHaveAttribute('href', TAKEOUT_URL)
  await expect(open).toHaveAttribute('target', '_blank')
  await expect(open).toHaveAttribute('rel', 'noopener noreferrer')

  // Buttons
  await page.getByRole('button', { name: '다음' }).click()
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await page.getByRole('button', { name: '이전 단계' }).click()
  await expectStep(page, 1, 'Google 테이크아웃 열기')
  await expect(page.getByRole('button', { name: '이전 단계' })).toBeDisabled()

  // A slow drag past halfway turns the page; a short one springs back; a flick turns it.
  await swipe(page, -0.6)
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await expectSettled(page)
  await swipe(page, -0.2)
  await expectSettled(page)
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await flick(page, -0.3)
  await expectStep(page, 3, '내보내기 만들기')
  await expectSettled(page)
  await swipe(page, 0.6)
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await expectSettled(page)
  // Past the first page: rubber band, then back.
  await page.getByRole('button', { name: '이전 단계' }).click()
  await swipe(page, 0.5)
  await expectSettled(page)
  await expectStep(page, 1, 'Google 테이크아웃 열기')

  // A Korean browser reads the default HTML history: no JSON step.
  for (const title of ['구독정보와 시청 기록만 고르기', '내보내기 만들기']) {
    await page.getByRole('button', { name: '다음' }).click()
    await expect(currentTitle(page)).toHaveText(title)
  }
  await page.getByRole('button', { name: '다음' }).click()
  await expectStep(page, 4, '메일이 오면 파일 받기')
  await page.getByRole('button', { name: '파일 받았어요' }).click()

  await expect(page).toHaveURL(/#upload$/)
  await expect(page.getByRole('heading', { name: '테이크아웃 파일 고르기' })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await expect(page).toHaveURL(/#summary$/)
  await expect(
    page.getByRole('heading', { name: `구독 ${expected.subscriptions}개` }),
  ).toBeVisible()

  // The guide is done: its progress is gone and a reload opens the summary.
  expect(await page.evaluate(() => localStorage.getItem('subsift-onboarding'))).toBeNull()
  await page.goto('/')
  await expect(page).toHaveURL(/#summary$/)

  const external = urls.filter((u) => !/^(data|blob):/.test(u) && new URL(u).origin !== ORIGIN)
  expect(external, 'external network requests').toEqual([])
})

test('returning while waiting for the email: 메일이 왔나요?', async ({ page }) => {
  await page.goto('/#guide')
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '다음' }).click()
  await expectStep(page, 4, '메일이 오면 파일 받기')

  // Leave and come back later.
  await page.goto('/')
  await expect(page).toHaveURL(/#welcome$/)
  await expect(page.getByRole('heading', { name: '메일이 왔나요?' })).toBeVisible()
  await expect(page.getByText('방금 테이크아웃 내보내기를 요청했어요')).toBeVisible()

  await page.getByText('아직 메일이 안 왔어요').click()
  await expect(page.getByText('작은 내보내기는 보통 몇 분이면 와요')).toBeVisible()

  // The guide reopens where it was left.
  await page.getByRole('button', { name: '가이드 다시 보기' }).click()
  await expectStep(page, 4, '메일이 오면 파일 받기')
  await page.getByRole('button', { name: '처음으로' }).click()
  await expect(page.getByRole('heading', { name: '메일이 왔나요?' })).toBeVisible()

  await page.getByRole('button', { name: '받은 파일 고르기' }).click()
  await expect(page).toHaveURL(/#upload$/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '메일이 왔나요?' })).toBeVisible()

  // Starting over forgets the export.
  await page.getByRole('button', { name: '처음부터 다시 하기' }).click()
  await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()
})

test('already have a file: straight to upload; back buttons agree with history', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '이미 테이크아웃 파일이 있어요' }).click()
  await expect(page).toHaveURL(/#upload$/)
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page).toHaveURL(/#welcome$/)

  await page.getByRole('button', { name: '시작하기' }).click()
  await page.getByRole('button', { name: '파일이 이미 있어요' }).click()
  await expect(page).toHaveURL(/#upload$/)
  await page.getByRole('button', { name: /아직 파일이 없어요/ }).click()
  await expect(page).toHaveURL(/#guide$/)
  await page.goBack()
  await expect(page).toHaveURL(/#upload$/)
  await page.goBack()
  await expect(page).toHaveURL(/#guide$/)
  await page.goBack()
  await expect(page).toHaveURL(/#welcome$/)

  // A deep link to the upload screen, then its back button: the welcome, not off the app.
  await page.goto('/#upload')
  await page.reload()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page).toHaveURL(/#welcome$/)
  await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()
})

test('arrow keys move through the guide', async ({ page }) => {
  await page.goto('/#guide')
  await expectStep(page, 1, 'Google 테이크아웃 열기')
  await page.keyboard.press('ArrowRight')
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expectStep(page, 1, 'Google 테이크아웃 열기')
})

test('no horizontal overflow at 360px, with default and large text', async ({ page }, info) => {
  // The test sets its own viewport, so other projects would only repeat it.
  test.skip(info.project.name !== 'phone', 'runs once, in the phone project')
  await page.setViewportSize({ width: 360, height: 640 })
  for (const size of ['100%', '150%']) {
    await page.goto('/')
    await page.addStyleTag({ content: `html { font-size: ${size} !important }` })
    expect(await loopOverflowX(page), `welcome ${size}`).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: '시작하기' }).click()
    for (let i = 0; i < 4; i++) {
      await expectSettled(page)
      expect(await overflowX(page), `guide ${i + 1} ${size}`).toBeLessThanOrEqual(0)
      const text = page.locator('.page:not([inert]) .text')
      const box = await text.boundingBox()
      expect(box && box.x + box.width, `guide ${i + 1} text inside`).toBeLessThanOrEqual(360)
      if (i < 3) await page.getByRole('button', { name: '다음' }).click()
    }
    await page.getByRole('button', { name: '파일 받았어요' }).click()
    await expect(page.locator('.drop')).toBeVisible()
    expect(await overflowX(page), `upload ${size}`).toBeLessThanOrEqual(0)
    await page.evaluate(() => localStorage.clear())
  }
})

test('reduced motion: still illustrations, pages change without sliding', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const names = await page
    .locator('.demo .card')
    .evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName))
  expect(names.every((n) => n === 'none')).toBe(true)

  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(page.locator('.page:not([inert]) .frame')).toHaveClass(/still/)
  // The target stays marked in the still frame.
  const tapOpacity = await page
    .locator('.page:not([inert]) .tap')
    .evaluate((e) => getComputedStyle(e).opacity)
  expect(tapOpacity).toBe('1')

  await page.getByRole('button', { name: '다음' }).click()
  // No spring: the track is on page 2 at once.
  const x = await page.evaluate(() => {
    const vp = document.querySelector<HTMLElement>('.viewport')!
    const tr = document.querySelector<HTMLElement>('.track')!
    return new DOMMatrix(getComputedStyle(tr).transform).m41 / vp.clientWidth
  })
  expect(x).toBeCloseTo(-1, 2)
  await expectStep(page, 2, '구독정보와 시청 기록만 고르기')
})

test.describe('browser language without readable HTML dates', () => {
  test.use({ locale: 'ja-JP' })

  test('the guide adds the switch-to-JSON step', async ({ page }) => {
    await page.goto('/#guide')
    // Japanese falls back to the English UI.
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '5')
    for (let i = 0; i < 2; i++)
      await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(currentTitle(page)).toHaveText('Choose the history format')
    await expect(page.locator('.page:not([inert]) .frame')).toHaveAttribute('data-step', 'format')
  })
})

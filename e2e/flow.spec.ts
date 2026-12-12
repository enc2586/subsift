import { readFileSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const expected = JSON.parse(readFileSync(`${FIXTURES}expected.json`, 'utf8')) as {
  kept: number
  subscriptions: number
  subscriptionIds: string[]
}
const KO_ZIP = `${FIXTURES}takeout-ko.zip`
const KO_HTML_ZIP = `${FIXTURES}takeout-ko-html.zip`

const ORIGIN = 'http://localhost:4173'

function assertSameOrigin(urls: string[]) {
  const external = urls.filter((u) => {
    if (/^(data|blob|about):/.test(u)) return false
    return new URL(u).origin !== ORIGIN
  })
  expect(external, 'external network requests').toEqual([])
}

/**
 * Every request of the test's context, asserted to be same-origin afterwards. CSP violations
 * (Chrome logs them as console errors) fail the test too: the dev server serves the same CSP.
 */
const test = base.extend<{ requests: string[] }>({
  requests: [
    async ({ context, page }, use) => {
      void page // the page must exist so the context has traffic
      const urls: string[] = []
      const violations: string[] = []
      context.on('request', (r) => urls.push(r.url()))
      context.on('console', (m) => {
        if (m.type() === 'error' && /Content Security Policy/i.test(m.text()))
          violations.push(m.text())
      })
      await use(urls)
      assertSameOrigin(urls)
      expect(violations, 'CSP violations').toEqual([])
    },
    { auto: true },
  ],
})

// ---- helpers --------------------------------------------------------------------------------

const topCard = (page: Page) => page.locator('[data-top]')
const topTitle = (page: Page) => page.locator('[data-top] .title')

async function titleOrNull(page: Page): Promise<string | null> {
  const t = topTitle(page)
  return (await t.count()) === 0 ? null : await t.first().innerText()
}

interface Tally {
  keep: number
  unsub: number
  skip: number
}

async function tally(page: Page): Promise<Tally> {
  const read = async (cls: string) => {
    const label = (await page.locator(`.tally li.${cls}`).getAttribute('aria-label')) ?? ''
    return Number(/(\d+)개/.exec(label)?.[1])
  }
  return { keep: await read('keep'), unsub: await read('unsub'), skip: await read('skip') }
}

const decided = (t: Tally) => t.keep + t.unsub + t.skip

async function fraction(page: Page): Promise<string> {
  return (await page.locator('.fraction').innerText()).replace(/\s+/g, ' ').trim()
}

async function importFile(page: Page, file: string) {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles(file)
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
}

async function startDeck(page: Page) {
  await importFile(page, KO_ZIP)
  await page.getByRole('button', { name: '다음' }).click()
  await page.getByRole('button', { name: '시작하기' }).click()
  await expect(topCard(page)).toBeVisible()
}

/** Waits until the top card is a different one (or the deck is empty). */
async function waitCardChange(page: Page, prev: string | null) {
  await expect.poll(() => titleOrNull(page)).not.toBe(prev)
}

async function drag(page: Page, dxFrac: number, dyFrac: number, steps = 12) {
  const box = await topCard(page).boundingBox()
  if (!box) throw new Error('no top card')
  const sx = box.x + box.width / 2
  const sy = box.y + box.height / 2
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(
      sx + (box.width * dxFrac * i) / steps,
      sy + (box.height * dyFrac * i) / steps,
    )
    await page.waitForTimeout(16)
  }
  // Let velocity decay so the gesture is judged on distance only.
  await page.waitForTimeout(120)
  await page.mouse.up()
}

const KEY_OF = { keep: 'ArrowRight', unsub: 'ArrowLeft', skip: 'ArrowUp' } as const

/** Decides cards by keyboard until the Result screen; returns final decision per title. */
async function finishDeck(page: Page, plan: (i: number) => 'keep' | 'unsub') {
  const finalDecision = new Map<string, 'keep' | 'unsub'>()
  let i = 0
  let skippedOnce = false
  for (;;) {
    const title = await titleOrNull(page)
    if (title === null) break
    if (!skippedOnce) {
      skippedOnce = true
      await page.keyboard.press(KEY_OF.skip)
      await waitCardChange(page, title)
      continue
    }
    const d = plan(i++)
    finalDecision.set(title, d)
    await page.keyboard.press(KEY_OF[d])
    await waitCardChange(page, title)
  }
  await expect(page.getByRole('heading', { name: '정리 완료' })).toBeVisible()
  return finalDecision
}

// ---- tests ----------------------------------------------------------------------------------

test.describe('import and summary', () => {
  test('takeout-ko.zip: counts match expected.json, summary labels, start deck', async ({
    page,
  }) => {
    await importFile(page, KO_ZIP)
    const done = page.locator('.panel', {
      has: page.getByRole('heading', { name: '불러오기 완료' }),
    })
    await expect(done).toContainText(`시청 ${expected.kept}건`)
    await expect(done).toContainText(`구독 ${expected.subscriptions}개`)

    await page.getByRole('button', { name: '다음' }).click()
    await expect(
      page.getByRole('heading', { name: `구독 ${expected.subscriptions}개` }),
    ).toBeVisible()
    let sum = 0
    for (const label of ['본 적 없음', '오래 안 봄', '뜸함', '보통', '자주 봄']) {
      const row = page.locator('li', { has: page.locator('.label', { hasText: label }) })
      await expect(row).toHaveCount(1)
      sum += Number(await row.locator('.num').innerText())
    }
    expect(sum).toBe(expected.subscriptions)

    await page.getByRole('button', { name: '시작하기' }).click()
    await expect(topCard(page)).toBeVisible()
    await expect(page.locator('.fraction')).toContainText(`0 / ${expected.subscriptions}`)
  })

  test('takeout-ko-html.zip in a fresh context: kept count matches', async ({ browser }) => {
    const ctx = await browser.newContext()
    const urls: string[] = []
    ctx.on('request', (r) => urls.push(r.url()))
    try {
      const page = await ctx.newPage()
      await importFile(page, KO_HTML_ZIP)
      const done = page.locator('.panel', {
        has: page.getByRole('heading', { name: '불러오기 완료' }),
      })
      await expect(done).toContainText(`시청 ${expected.kept}건`)
      await expect(done).toContainText(`구독 ${expected.subscriptions}개`)
      expect(urls.length).toBeGreaterThan(0)
      assertSameOrigin(urls)
    } finally {
      await ctx.close()
    }
  })
})

test.describe('deck gestures', () => {
  test('pointer drags: right keeps, left unsubs, small drag returns, up skips', async ({
    page,
  }) => {
    await startDeck(page)
    const total = expected.subscriptions
    expect(await fraction(page)).toBe(`0 / ${total}`)

    // Small drag (< 30% of width) springs back with no decision.
    const t0 = await titleOrNull(page)
    await drag(page, 0.15, 0)
    await page.waitForTimeout(600)
    expect(await titleOrNull(page)).toBe(t0)
    expect(decided(await tally(page))).toBe(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // Right > 30% -> keep.
    await drag(page, 0.6, 0)
    await waitCardChange(page, t0)
    await expect.poll(() => tally(page)).toEqual({ keep: 1, unsub: 0, skip: 0 })
    expect(await fraction(page)).toBe(`1 / ${total}`)

    // Left > 30% -> unsub.
    const t1 = await titleOrNull(page)
    await drag(page, -0.6, 0)
    await waitCardChange(page, t1)
    await expect.poll(() => tally(page)).toEqual({ keep: 1, unsub: 1, skip: 0 })

    // Up -> skip, and the card goes to the end of the queue.
    const t2 = await titleOrNull(page)
    await drag(page, 0, -0.6)
    await waitCardChange(page, t2)
    await expect.poll(() => tally(page)).toEqual({ keep: 1, unsub: 1, skip: 1 })
    expect(await titleOrNull(page)).not.toBe(t2)
  })

  test('buttons and keyboard record decisions; undo back to zero', async ({ page }) => {
    await startDeck(page)
    const seen: (string | null)[] = []
    const step = async (act: () => Promise<void>, want: Tally) => {
      const prev = await titleOrNull(page)
      seen.push(prev)
      await act()
      await waitCardChange(page, prev)
      await expect.poll(() => tally(page)).toEqual(want)
    }
    await step(() => page.getByRole('button', { name: /^keep/ }).click(), {
      keep: 1,
      unsub: 0,
      skip: 0,
    })
    await step(() => page.getByRole('button', { name: /^구독 취소/ }).click(), {
      keep: 1,
      unsub: 1,
      skip: 0,
    })
    await step(() => page.getByRole('button', { name: /^나중에/ }).click(), {
      keep: 1,
      unsub: 1,
      skip: 1,
    })
    await step(() => page.keyboard.press('ArrowRight'), { keep: 2, unsub: 1, skip: 1 })
    await step(() => page.keyboard.press('ArrowLeft'), { keep: 2, unsub: 2, skip: 1 })
    await step(() => page.keyboard.press('ArrowUp'), { keep: 2, unsub: 2, skip: 2 })
    // Skips are not counted as decided in the progress fraction.
    expect(await fraction(page)).toBe(`4 / ${expected.subscriptions}`)

    // Undo everything, one by one (alternate keyboard and button). The card returns each time.
    const undoBtn = page.getByRole('button', { name: /^되돌리기/ })
    for (let n = 5; n >= 0; n--) {
      const before = await titleOrNull(page)
      if (n % 2) await page.keyboard.press('z')
      else await undoBtn.click()
      await expect.poll(async () => decided(await tally(page))).toBe(n)
      await expect.poll(() => titleOrNull(page)).toBe(seen[n])
      expect(await titleOrNull(page)).not.toBe(before)
    }
    expect(await tally(page)).toEqual({ keep: 0, unsub: 0, skip: 0 })
    await expect(undoBtn).toBeDisabled()
    expect(await fraction(page)).toBe(`0 / ${expected.subscriptions}`)
  })

  test('reload mid-deck resumes at the same card; undo works afterwards', async ({ page }) => {
    await startDeck(page)
    const titles: (string | null)[] = []
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowLeft']) {
      const prev = await titleOrNull(page)
      titles.push(prev)
      await page.keyboard.press(key)
      await waitCardChange(page, prev)
    }
    await expect.poll(async () => decided(await tally(page))).toBe(5)
    const title = await titleOrNull(page)
    const counts = await tally(page)
    const frac = await fraction(page)

    await page.reload()
    await expect(topCard(page)).toBeVisible()
    expect(await titleOrNull(page)).toBe(title)
    expect(await tally(page)).toEqual(counts)
    expect(await fraction(page)).toBe(frac)

    await page.keyboard.press('z')
    await expect.poll(() => titleOrNull(page)).toBe(titles[4])
    expect(await tally(page)).toEqual({ keep: 2, unsub: 1, skip: 1 })
  })

  test('tap opens the detail dialog; Esc closes it', async ({ page }) => {
    await startDeck(page)
    const title = await titleOrNull(page)
    await topCard(page).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(title ?? '')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(decided(await tally(page))).toBe(0)
    expect(await titleOrNull(page)).toBe(title)
  })

  test('layout: top card and action buttons are fully inside the viewport', async ({ page }) => {
    await startDeck(page)
    const vp = page.viewportSize()
    if (!vp) throw new Error('no viewport')
    const inside = async (loc: Locator, what: string) => {
      const box = await loc.boundingBox()
      expect(box, what).not.toBeNull()
      const b = box!
      expect(b.x, `${what} left`).toBeGreaterThanOrEqual(0)
      expect(b.y, `${what} top`).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width, `${what} right`).toBeLessThanOrEqual(vp.width)
      expect(b.y + b.height, `${what} bottom`).toBeLessThanOrEqual(vp.height)
    }
    await inside(topCard(page), 'slot')
    await inside(page.locator('[data-top] article.card'), 'card')
    for (const name of [/^keep/, /^구독 취소/, /^나중에/, /^되돌리기/]) {
      await inside(page.getByRole('button', { name }), String(name))
    }
    // Nothing overlaps the buttons: the card must end above the first button row.
    const card = (await topCard(page).boundingBox())!
    const keep = (await page.getByRole('button', { name: /^keep/ }).boundingBox())!
    const overlapsX = card.x < keep.x + keep.width && keep.x < card.x + card.width
    const overlapsY = card.y < keep.y + keep.height && keep.y < card.y + card.height
    expect(overlapsX && overlapsY, 'card overlaps keep button').toBe(false)
  })
})

test.describe('result, export, settings', () => {
  test('result list equals unsubbed channels; cancel returns one to the deck; download', async ({
    page,
  }) => {
    await startDeck(page)
    const decisions = await finishDeck(page, (i) => (i % 3 === 0 ? 'unsub' : 'keep'))
    const unsubTitles = [...decisions].filter(([, d]) => d === 'unsub').map(([t]) => t)
    expect(unsubTitles.length).toBeGreaterThan(5)
    expect(decisions.size).toBe(expected.subscriptions)

    const rows = page.locator('ul.rows > li')
    const listTitles = async () => rows.locator('.title').allInnerTexts()
    await expect(rows).toHaveCount(unsubTitles.length)
    expect((await listTitles()).sort()).toEqual([...unsubTitles].sort())

    // Download text: exact set of the listed channel URLs.
    const hrefs = await rows
      .locator('a[href]')
      .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))
    expect(hrefs).toHaveLength(unsubTitles.length)
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '텍스트 다운로드' }).click(),
    ])
    const stream = await dl.createReadStream()
    const chunks: Buffer[] = []
    for await (const c of stream) chunks.push(c as Buffer)
    const text = Buffer.concat(chunks).toString('utf8')
    const lines = text.split('\n').filter((l) => l !== '')
    expect(text.endsWith('\n')).toBe(true)
    expect(dl.suggestedFilename()).toMatch(/^subsift-unsub-\d{8}\.txt$/)
    expect(lines).toHaveLength(unsubTitles.length)
    for (const l of lines) {
      expect(l).toMatch(/^https:\/\/www\.youtube\.com\/channel\/UC[\w-]{22}$/)
      expect(expected.subscriptionIds).toContain(l.split('/').pop())
    }
    expect([...lines].sort()).toEqual([...hrefs].sort())

    // Cancel one decision: it leaves the list and comes back at the top of the deck.
    const removed = (await listTitles())[0]
    await rows.first().getByRole('button', { name: '결정 취소' }).click()
    await expect(rows).toHaveCount(unsubTitles.length - 1)
    expect(await listTitles()).not.toContain(removed)
    await page.getByRole('button', { name: '남은 카드 계속하기' }).click()
    await expect(topCard(page)).toBeVisible()
    expect(await titleOrNull(page)).toBe(removed)
  })

  test('settings: change threshold and save; wipe all data', async ({ page }) => {
    await startDeck(page)
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => decided(await tally(page))).toBe(1)

    await page.getByRole('button', { name: '설정' }).click()
    const stale = page.locator('input[type=number]').first()
    await expect(page.getByRole('button', { name: '저장' })).toBeEnabled() // settings loaded
    await stale.fill('400')
    await page.getByRole('button', { name: '저장' }).click()
    await expect(page.getByText('기준값을 저장했습니다')).toBeVisible()
    await page.getByRole('button', { name: '돌아가기' }).click()
    await expect(topCard(page)).toBeVisible()
    expect(decided(await tally(page))).toBe(1)

    // The saved threshold persists across a reload.
    await page.reload()
    await page.getByRole('button', { name: '설정' }).click()
    await expect(page.locator('input[type=number]').first()).toHaveValue('400')

    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: /데이터 모두 삭제/ }).click()
    await expect(page.locator('input[type=file]').first()).toBeVisible()

    // Nothing of ours is left on the device: no databases at all, no web storage.
    const left = await page.evaluate(async () => ({
      databases: (await indexedDB.databases()).map((d) => d.name),
      localStorage: localStorage.length,
      sessionStorage: sessionStorage.length,
    }))
    expect(left).toEqual({ databases: [], localStorage: 0, sessionStorage: 0 })
  })
})

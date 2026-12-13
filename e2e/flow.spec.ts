import { readFileSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { startAll } from './plan'
import { ORIGIN } from './ports'

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const expected = JSON.parse(readFileSync(`${FIXTURES}expected.json`, 'utf8')) as {
  kept: number
  subscriptions: number
  subscriptionIds: string[]
}
const KO_ZIP = `${FIXTURES}takeout-ko.zip`
const KO_HTML_ZIP = `${FIXTURES}takeout-ko-html.zip`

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

/** A group row on the plan screen (#plan), by its exact name. */
const planGroup = (page: Page, name: string) =>
  page.locator('li.group', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })

async function importFile(page: Page, file: string) {
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(file)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
}

async function startDeck(page: Page) {
  await importFile(page, KO_ZIP)
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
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
    const done = page.locator('[data-slot=card]', {
      has: page.getByRole('heading', { name: '불러오기 완료' }),
    })
    await expect(done).toContainText(`시청 ${expected.kept}건`)
    await expect(done).toContainText(`구독 ${expected.subscriptions}개`)

    await page.getByRole('button', { name: '다음' }).click()
    await expect(page.getByText(`${expected.subscriptions}개 구독이 기다려요`)).toBeVisible()
    // The plan screen lists the groups with their counts (empty groups are left out).
    await page.getByRole('button', { name: '시작하기' }).click()
    await expect(page).toHaveURL(/#plan$/)
    await expect(page.locator('li.group').first()).toBeVisible()
    let sum = 0
    for (const label of ['본 적 없음', '오래 안 봄', '뜸함', '보통', '자주 봄']) {
      const row = planGroup(page, label)
      if (await row.count()) sum += parseInt(await row.locator('.count').innerText())
    }
    expect(sum).toBe(expected.subscriptions)
    await page.goBack()

    await startAll(page)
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
      const done = page.locator('[data-slot=card]', {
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

test('the 다른 사람과 비교 tile says it is coming soon', async ({ page }) => {
  await importFile(page, KO_ZIP)
  await page.getByRole('button', { name: '다음' }).click()
  await page.getByRole('button', { name: '다른 사람과 비교' }).click()
  const dialog = page.getByRole('dialog', { name: '준비 중이에요' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '확인' }).click()
  await expect(dialog).toHaveCount(0)
})

test.describe('sift plan', () => {
  test('the suggested plan swipes only 뜸함 and 보통; custom and the criteria sheet', async ({
    page,
  }) => {
    await importFile(page, KO_ZIP)
    await page.getByRole('button', { name: '다음' }).click()
    await expect(page.getByText(`${expected.subscriptions}개 구독이 기다려요`)).toBeVisible()
    await page.getByRole('button', { name: '시작하기' }).click()
    await expect(page).toHaveURL(/#plan$/)
    await expect(page.locator('li.group').first()).toBeVisible()
    const n = async (label: string) => {
      const row = planGroup(page, label)
      return (await row.count()) ? parseInt(await row.locator('.count').innerText()) : 0
    }
    const sift = (await n('뜸함')) + (await n('보통'))
    const often = await n('자주 봄')
    await expect(page.getByRole('heading', { name: '어떻게 정리할까요?' })).toBeVisible()
    await expect(page.getByRole('radio', { name: '추천' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('button', { name: `카드 ${sift}장 넘기기` })).toBeVisible()

    await page.getByRole('button', { name: "'뜸함' 기준 보기" }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toContainText('지난 365일 동안 1~2번 봤어요.')
    await sheet.getByRole('button', { name: '닫기' }).click()
    await expect(sheet).toHaveCount(0)

    // Custom: send 자주 봄 through the deck as well.
    await page.getByRole('radio', { name: '직접 설정' }).click()
    await page
      .getByRole('radiogroup', { name: "'자주 봄' 채널을 어떻게 할까요?" })
      .getByRole('radio', { name: '직접' })
      .click()
    // Card order: name order is remembered and used by the deck.
    const order = page.getByRole('combobox', { name: '정렬' })
    await expect(order).toHaveValue('suggestion')
    await order.selectOption('name')
    await page.getByRole('button', { name: `카드 ${sift + often}장 넘기기` }).click()
    await expect(page).toHaveURL(/#deck$/)
    await expect(topCard(page)).toBeVisible()
    const pre = expected.subscriptions - sift - often
    await expect(page.locator('.fraction')).toContainText(`${pre} / ${expected.subscriptions}`)
    expect(
      await page.evaluate(async () => {
        const req = indexedDB.open('subsift')
        const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)))
        const tx = db.transaction('settings').objectStore('settings').getAll()
        const all = await new Promise<{ sortMode: string }[]>(
          (r) => (tx.onsuccess = () => r(tx.result)),
        )
        return all[0]?.sortMode
      }),
    ).toBe('name')

    // Back leads to the summary, not to the plan that was already applied.
    await page.goBack()
    await expect(page).toHaveURL(/#summary$/)
    await expect(page.getByRole('button', { name: '이어하기' })).toBeVisible()
  })
})

test.describe('내 시청 통계', () => {
  test('summary opens the statistics screen; it fits the width and survives reload', async ({
    page,
  }) => {
    await importFile(page, KO_ZIP)
    await page.getByRole('button', { name: '다음' }).click()
    await page.getByRole('button', { name: '내 시청 통계' }).click()
    await expect(page).toHaveURL(/#insights$/)
    const tile = page.locator('.tile', { hasText: '총 시청' })
    await expect(tile).toContainText(`${expected.kept}회`)
    await expect(page.getByRole('heading', { name: '언제 보나요' })).toBeVisible()
    await expect(page.locator('.heat .cell')).toHaveCount(7 * 24)
    await expect(page.getByRole('heading', { name: '1년 동안 많이 본 채널' })).toBeVisible()
    // Tapping a heatmap cell explains it.
    await page
      .locator('.heat .cell')
      .nth(24 * 5 + 21)
      .click()
    await expect(page.locator('.tip').first()).toContainText('토요일 21시')
    // No horizontal overflow.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    await page.reload()
    await expect(page.locator('.tile', { hasText: '총 시청' })).toBeVisible()
    await page.getByRole('button', { name: '요약으로' }).click()
    await expect(page).toHaveURL(/#summary$/)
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

  test('5s after a card was first picked up, the header or the space above the card suggests "나중에"', async ({
    page,
  }) => {
    // The 5s timer runs on a fake clock. It is stopped while the card is dragged, so a slow
    // machine cannot use up the 5s, and moved forward by hand.
    await page.clock.install()
    await startDeck(page)
    await page.clock.pauseAt(Date.now() + 60_000)
    const hint = page.locator('.later-hint', { hasText: '나중에' })
    // Pick it up briefly and let it spring back: the timer keeps running.
    const t0 = await titleOrNull(page)
    await drag(page, 0.1, 0)
    await page.clock.runFor(4900)
    await expect(hint).toHaveCount(0)
    await page.clock.runFor(100)
    await page.clock.resume()
    await expect(hint).toBeVisible()
    expect(await titleOrNull(page)).toBe(t0)
    // Over the header on narrow screens, just above the card on wide ones: never on the card.
    // The stage is the card's resting box (the card itself may still be tilting back).
    const hb = await hint.boundingBox()
    const sb = await page.locator('.stage').boundingBox()
    if (!hb || !sb) throw new Error('no box')
    expect(hb.y + hb.height).toBeLessThanOrEqual(sb.y)
    // On wide screens it also stays clear of the top bar.
    if ((await page.locator('.deck.wide').count()) > 0) {
      const bar = await page.locator('.deck > header').boundingBox()
      if (!bar) throw new Error('no bar')
      expect(hb.y).toBeGreaterThanOrEqual(bar.y + bar.height)
    }
    await expect(hint.locator('.cue')).toBeVisible()
    // It stays until the card is moved.
    await page.clock.runFor(5500)
    await expect(hint).toBeVisible()
    // Swiping it up defers the card and clears the hint.
    await drag(page, 0, -0.6)
    await waitCardChange(page, t0)
    await expect(hint).toHaveCount(0)
    await expect.poll(() => tally(page)).toEqual({ keep: 0, unsub: 0, skip: 1 })
  })

  test('tapping the "나중에" hint in the header dismisses it', async ({ page }) => {
    await page.clock.install()
    await startDeck(page)
    test.skip((await page.locator('.deck.wide').count()) > 0, 'header hint is narrow only')
    const t0 = await titleOrNull(page)
    await drag(page, 0.1, 0)
    const hint = page.locator('.later-bar')
    await page.clock.runFor(5000)
    await expect(hint).toBeVisible()
    await hint.click()
    await expect(hint).toHaveCount(0)
    expect(await titleOrNull(page)).toBe(t0)
  })

  test('no "나중에" hint for a card that was never picked up', async ({ page }) => {
    await page.clock.install()
    await startDeck(page)
    await page.clock.runFor(5600)
    await expect(page.locator('.later-hint')).toHaveCount(0)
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
    await step(() => page.getByRole('button', { name: /^유지/ }).click(), {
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

  test('a decision vibrates once by default, and not after turning the setting off', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { buzzes: number }
      w.buzzes = 0
      navigator.vibrate = () => (++w.buzzes, true)
    })
    const buzzes = () => page.evaluate(() => (window as unknown as { buzzes: number }).buzzes)
    const decide = async () => {
      const prev = await titleOrNull(page)
      await page.getByRole('button', { name: /^유지/ }).click()
      await waitCardChange(page, prev)
    }
    await startDeck(page)
    await decide()
    expect(await buzzes()).toBe(1)

    await page.getByRole('button', { name: '설정' }).click()
    const toggle = page.getByRole('switch', { name: '카드 넘길 때 진동' })
    if (!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) {
      await expect(toggle).toHaveCount(0)
      return
    }
    await expect(toggle).toBeChecked()
    await toggle.uncheck()
    await page.getByRole('button', { name: '돌아가기' }).click()
    await expect(topCard(page)).toBeVisible()
    await decide()
    expect(await buzzes()).toBe(1)
  })

  test('back button closes the detail and stays on the deck', async ({ page }) => {
    await startDeck(page)
    const title = await titleOrNull(page)
    const dialog = page.getByRole('dialog')

    await topCard(page).click()
    await expect(dialog).toBeVisible()
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/#deck$/)
    expect(await titleOrNull(page)).toBe(title)

    // Closed another way, the sheet leaves no entry behind: back leaves the deck at once.
    await topCard(page).click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // Removing the entry is asynchronous; wait for it before pressing back.
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull()
    await page.goBack()
    await expect(page).toHaveURL(/#summary$/)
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
    for (const name of [/^유지/, /^구독 취소/, /^나중에/, /^되돌리기/]) {
      await inside(page.getByRole('button', { name }), String(name))
    }
    // Nothing overlaps the buttons: the card must end above the first button row.
    const card = (await topCard(page).boundingBox())!
    const keep = (await page.getByRole('button', { name: /^유지/ }).boundingBox())!
    const overlapsX = card.x < keep.x + keep.width && keep.x < card.x + card.width
    const overlapsY = card.y < keep.y + keep.height && keep.y < card.y + card.height
    expect(overlapsX && overlapsY, 'card overlaps 유지 button').toBe(false)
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

  test('settings: random order persists across reloads and reshuffles', async ({ page }) => {
    await startDeck(page)
    await page.getByRole('button', { name: '설정' }).click()
    await expect(page.getByLabel('카드 순서')).toBeEnabled() // settings loaded
    await expect(page.getByRole('button', { name: '다시 섞기' })).toHaveCount(0)
    await page.getByLabel('카드 순서').selectOption('random')
    await expect(page.getByRole('button', { name: '다시 섞기' })).toBeVisible()
    const seed = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('subsift')
            req.onsuccess = () => {
              const g = req.result.transaction('settings').objectStore('settings').getAll()
              g.onsuccess = () => {
                const s = g.result.find((v) => v && typeof v === 'object' && 'shuffleSeed' in v)
                req.result.close()
                resolve(s?.shuffleSeed ?? -1)
              }
            }
          }),
      )
    await expect.poll(seed).toBeGreaterThan(0)
    const first = await seed()
    await page.getByRole('button', { name: '돌아가기' }).click()
    const top = await titleOrNull(page)

    // Same order after a reload.
    await page.reload()
    await expect(topCard(page)).toBeVisible()
    expect(await titleOrNull(page)).toBe(top)

    await page.getByRole('button', { name: '설정' }).click()
    await expect(page.getByLabel('카드 순서')).toHaveValue('random')
    await page.getByRole('button', { name: '다시 섞기' }).click()
    await expect(page.getByText('카드 순서를 다시 섞었어요')).toBeVisible()
    await expect.poll(seed).not.toBe(first)
  })

  test('settings: theme overrides the system scheme and persists across reloads', async ({
    page,
  }) => {
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const DARK = 'rgb(9, 9, 11)'
    const LIGHT = 'rgb(250, 250, 250)'
    await page.emulateMedia({ colorScheme: 'light' })
    await startDeck(page)
    expect(await bg()).toBe(LIGHT)

    await page.getByRole('button', { name: '설정' }).click()
    const theme = (name: string) => page.getByRole('radio', { name, exact: true })
    await expect(theme('자동')).toBeChecked()
    await theme('다크').click()
    await expect.poll(bg).toBe(DARK)

    await page.reload()
    await expect.poll(bg).toBe(DARK)
    await page.getByRole('button', { name: '설정' }).click()
    await expect(theme('다크')).toBeChecked()

    // A pinned light theme wins over a dark system; 'system' follows it again.
    await page.emulateMedia({ colorScheme: 'dark' })
    await theme('라이트').click()
    await expect.poll(bg).toBe(LIGHT)
    await theme('자동').click()
    await expect.poll(bg).toBe(DARK)
  })

  test('settings: change threshold and save; wipe all data', async ({ page }) => {
    await startDeck(page)
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => decided(await tally(page))).toBe(1)

    await page.getByRole('button', { name: '설정' }).click()
    const STALE = /마지막 시청 후 \d+일 넘게 안 봄/
    // The row only opens a dialog; nothing changes until it is saved there.
    await page.getByRole('button', { name: STALE }).click()
    const dialog = page.getByRole('dialog', { name: '오래 안 봄 기준값' })
    const typed = dialog.getByRole('spinbutton', { name: '기준값 직접 입력' })
    const slider = dialog.getByRole('slider', { name: '기준값' })
    await typed.fill('500')
    await expect(slider).toHaveAttribute('aria-valuenow', '500')
    // Touching the bar alone changes nothing; dragging moves the value from where it was.
    const box = (await slider.boundingBox())!
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2)
    await expect(slider).toHaveAttribute('aria-valuenow', '500')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    expect(Number(await slider.getAttribute('aria-valuenow'))).toBeLessThan(500)
    await slider.press('End')
    await expect(slider).toHaveAttribute('aria-valuenow', '1095')
    await dialog.getByRole('button', { name: '기본 365일' }).click()
    await expect(typed).toHaveValue('365')
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(page.getByRole('button', { name: STALE })).toContainText('365일')

    await page.getByRole('button', { name: STALE }).click()
    await typed.fill('400')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(page.getByText('기준값을 저장했어요')).toBeVisible()
    await page.getByRole('button', { name: '돌아가기' }).click()
    await expect(topCard(page)).toBeVisible()
    expect(decided(await tally(page))).toBe(1)

    // The saved threshold persists across a reload.
    await page.reload()
    await page.getByRole('button', { name: '설정' }).click()
    await expect(page.getByRole('button', { name: STALE })).toContainText('400일')
    await page.getByRole('radio', { name: '다크' }).click() // stored in localStorage; wiped below

    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: /데이터 모두 삭제/ }).click()
    // Back to the first-run welcome.
    await expect(page).toHaveURL(/#welcome$/)
    await expect(page.getByRole('button', { name: '시작하기' })).toBeVisible()

    // Nothing of ours is left on the device: no databases at all, no web storage.
    const left = await page.evaluate(async () => ({
      databases: (await indexedDB.databases()).map((d) => d.name),
      localStorage: localStorage.length,
      sessionStorage: sessionStorage.length,
    }))
    expect(left).toEqual({ databases: [], localStorage: 0, sessionStorage: 0 })
  })
})

test.describe('keyboard, breaks, wide layout', () => {
  test('Enter opens the detail, ? toggles the shortcut help; keys do nothing under a modal', async ({
    page,
  }) => {
    await startDeck(page)
    const first = await titleOrNull(page)
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(first ?? '')
    await expect(dialog.locator('.verdict')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    expect(await titleOrNull(page)).toBe(first)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // The closed <dialog> leaves the DOM a moment after it leaves the accessibility tree.
    await expect(page.locator('dialog')).toHaveCount(0)
    await page.keyboard.press('?')
    const help = page.getByRole('dialog', { name: '키보드 단축키' })
    await expect(help).toBeVisible()
    await expect(help).toContainText('되돌리기')
    await page.keyboard.press('ArrowLeft')
    expect(await titleOrNull(page)).toBe(first)
    await page.keyboard.press('?')
    await expect(help).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => titleOrNull(page)).not.toBe(first)
  })

  test('wide screens show the analysis panel next to the card', async ({ page }) => {
    await startDeck(page)
    const side = page.getByRole('complementary', { name: '채널 분석' })
    const vp = page.viewportSize()!
    if (vp.width >= 1100 && vp.height >= 600) {
      await expect(side).toBeVisible()
      // Complements the card: no repeated verdict box or timeline, but more numbers.
      await expect(side.locator('.verdict')).toHaveCount(0)
      await expect(side.locator('.timeline')).toHaveCount(0)
      await expect(side.locator('.score')).toContainText('점수')
      await expect(side).toContainText('최근 본 영상')
      await expect(side).toContainText('그 밖의 수치')
      // The card shows the numbers toned by side; the reasons with their points live in the panel.
      await expect(topCard(page).locator('.why')).toHaveCount(0)
      await expect(topCard(page).locator('.tiles')).toBeVisible()
      const first = await titleOrNull(page)
      await expect(side).toContainText(first ?? '')
      const card = (await topCard(page).boundingBox())!
      const box = (await side.boundingBox())!
      expect(box.x >= card.x + card.width || box.x + box.width <= card.x).toBe(true)
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => titleOrNull(page)).not.toBe(first)
      await expect(side).not.toContainText(first ?? '')
    } else {
      await expect(side).toHaveCount(0)
    }
  })

  test('Pretendard is bundled and served from our own origin', async ({ page }) => {
    await startDeck(page)
    const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily)
    expect(family).toContain('Pretendard')
    await expect
      .poll(() => page.evaluate(() => document.fonts.check('16px "Pretendard Variable"', '가')))
      .toBe(true)
  })
})

test.describe('first-run guide', () => {
  test('shows once, does not block swiping, and can be reopened from the help', async ({
    page,
  }) => {
    await startDeck(page)
    const guide = page.getByRole('note', { name: '사용 방법' })
    await expect(guide).toBeVisible()
    await expect(guide).toContainText('오른쪽으로 밀기')
    await expect(guide).toContainText('바로 취소되지 않아요')
    await expect(guide).toContainText('구독 취소')
    // The card underneath still opens on tap and decides on keys.
    await topCard(page).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(guide).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await expect(guide).toHaveCount(0)
    await expect.poll(async () => decided(await tally(page))).toBe(1)

    // Remembered across reloads. The flag is written to IndexedDB after the guide is gone, so a
    // reload straight away can cut the write short.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<boolean>((resolve) => {
              const req = indexedDB.open('subsift')
              req.onsuccess = () => {
                const g = req.result.transaction('settings').objectStore('settings').getAll()
                g.onsuccess = () => {
                  const done = g.result.some((v) => v && typeof v === 'object' && v.onboarded)
                  req.result.close()
                  resolve(done)
                }
              }
            }),
        ),
      )
      .toBe(true)
    await page.reload()
    await expect(topCard(page)).toBeVisible()
    await expect(guide).toHaveCount(0)

    await page.keyboard.press('?')
    await page.getByRole('button', { name: '처음 안내 다시 보기' }).click()
    await expect(guide).toBeVisible()
    await page.getByRole('button', { name: '알겠어요' }).click()
    await expect(guide).toHaveCount(0)
  })
})

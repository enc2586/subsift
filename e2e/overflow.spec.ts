import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * Finds text that is cut off or pushed out of view, on every screen, in both languages, in every
 * viewport project. Three kinds of finding:
 *  - clipped: an element that clips its content (overflow other than visible) has text wider or
 *    taller than its box, so some of the text is hidden. Intentional scrollers are skipped.
 *  - ellipsis: `text-overflow: ellipsis` is cutting text. Allowed only on elements marked
 *    `data-truncate` (channel names and titles of unknown length).
 *  - offscreen: a text box sticks out of the viewport horizontally (or is cut by the page edge).
 *  - select: an option of a `<select>` is wider than the room the closed control has for it.
 *    The shown value has no text box of its own, so the checks above cannot see it.
 */

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const KO_ZIP = `${FIXTURES}takeout-ko.zip`

interface Finding {
  kind: 'clipped' | 'ellipsis' | 'offscreen' | 'select'
  where: string
  text: string
  detail: string
}

/** Runs in the page. Keep it self-contained (serialized by Playwright). */
function scan(): Finding[] {
  const out: Finding[] = []
  const vw = document.documentElement.clientWidth
  const label = (el: Element): string => {
    const parts: string[] = []
    let cur: Element | null = el
    for (let i = 0; cur && cur !== document.body && i < 4; i++) {
      const id = cur.id ? `#${cur.id}` : ''
      const cls =
        typeof cur.className === 'string' && cur.className.trim()
          ? '.' +
            cur.className
              .trim()
              .split(/\s+/)
              .filter((c) => !c.startsWith('svelte-'))
              .slice(0, 2)
              .join('.')
          : ''
      parts.unshift(`${cur.tagName.toLowerCase()}${id}${cls}`)
      cur = cur.parentElement
    }
    return parts.join(' > ')
  }
  const fmt = (r: DOMRect | DOMRectReadOnly): string =>
    `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`
  const ownText = (el: Element): string =>
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
  const visible = (el: Element): boolean => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)
      return false
    // Off-screen content under `content-visibility: auto` is not rendered; its boxes are guesses.
    if (!el.checkVisibility({ contentVisibilityAuto: true })) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  // Skip anything inside an element that is intentionally off screen or not shown.
  const hiddenByAncestor = (el: Element): boolean => {
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      if (cur.classList.contains('sr-only')) return true
      // LayerChart's 0x0 svg, parked off screen, that it measures text widths in.
      if (cur.id === '__text_measurement_id') return true
      if (cur.hasAttribute('inert') || cur.hasAttribute('data-overflow-ok')) return true
      const cs = getComputedStyle(cur)
      if (cs.display === 'none' || cs.visibility === 'hidden') return true
      // Content of a closed <details> is skipped by the browser but still has boxes.
      if (
        cur.parentElement instanceof HTMLDetailsElement &&
        !cur.parentElement.open &&
        cur.tagName !== 'SUMMARY'
      )
        return true
    }
    return false
  }

  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (!visible(el) || hiddenByAncestor(el)) continue
    const text = ownText(el)
    if (!text) continue
    const cs = getComputedStyle(el)
    const where = label(el)
    const short = text.length > 60 ? `${text.slice(0, 57)}...` : text

    const clips = cs.overflowX !== 'visible' || cs.overflowY !== 'visible'
    const scrolls = /auto|scroll/.test(cs.overflowX + cs.overflowY)
    if (clips && !scrolls) {
      const w = el.scrollWidth - el.clientWidth
      const h = el.scrollHeight - el.clientHeight
      if (cs.textOverflow === 'ellipsis' && w > 1) {
        if (!el.hasAttribute('data-truncate'))
          out.push({ kind: 'ellipsis', where, text: short, detail: `${w}px too wide` })
      } else if (w > 1 || h > 1) {
        out.push({ kind: 'clipped', where, text: short, detail: `+${w}px wide, +${h}px tall` })
      }
    }

    // The text itself, wherever it actually lands.
    const range = document.createRange()
    range.selectNodeContents(el)
    for (const r of Array.from(range.getClientRects())) {
      if (r.width === 0 || r.height === 0) continue
      if (r.left < -1 || r.right > vw + 1) {
        out.push({
          kind: 'offscreen',
          where,
          text: short,
          detail: `x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`,
        })
        break
      }
    }
  }

  // Every option, not just the selected one: any of them can become the shown value.
  const ruler = document.createElement('span')
  for (const el of Array.from(document.body.querySelectorAll('select'))) {
    if (!visible(el) || hiddenByAncestor(el)) continue
    const cs = getComputedStyle(el)
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    ruler.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'
    // Property by property: the `font` shorthand reads back empty for many elements.
    for (const p of ['family', 'size', 'weight', 'style', 'stretch', 'variant', 'feature-settings'])
      ruler.style.setProperty(`font-${p}`, cs.getPropertyValue(`font-${p}`))
    ruler.style.letterSpacing = cs.letterSpacing
    document.body.append(ruler)
    for (const option of Array.from(el.options)) {
      ruler.textContent = option.label
      const over = Math.ceil(ruler.getBoundingClientRect().width - room)
      if (over > 1)
        out.push({
          kind: 'select',
          where: label(el),
          text: option.label,
          detail: `${over}px too wide for ${Math.round(room)}px`,
        })
    }
    ruler.remove()
  }

  // Text clipped by an ancestor that is not the element itself (a card, a sheet, a row).
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (!visible(el) || hiddenByAncestor(el)) continue
    const text = ownText(el)
    if (!text) continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0)
    if (!rects.length) continue
    for (
      let anc = el.parentElement;
      anc && anc !== document.documentElement;
      anc = anc.parentElement
    ) {
      const cs = getComputedStyle(anc)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) break
      const box = anc.getBoundingClientRect()
      const cut = rects.some(
        (r) =>
          (cs.overflowX !== 'visible' && (r.left < box.left - 1 || r.right > box.right + 1)) ||
          (cs.overflowY !== 'visible' && (r.top < box.top - 1 || r.bottom > box.bottom + 1)),
      )
      if (cut && !anc.hasAttribute('data-overflow-ok')) {
        const short = text.length > 60 ? `${text.slice(0, 57)}...` : text
        out.push({
          kind: 'clipped',
          where: `${label(el)}  (cut by ${label(anc)})`,
          text: short,
          detail: `text ${fmt(rects[0])} vs box ${fmt(box)}`,
        })
        break
      }
    }
  }
  return out
}

/**
 * Waits until the screen has stopped changing: entrance animations are jumped to their end, looping
 * ones are held still, and then every box (springs, data that arrives late) has to stay put for a
 * while.
 */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const snapshot = () =>
      Array.from(document.body.querySelectorAll('*'), (el) => {
        const r = el.getBoundingClientRect()
        return `${r.x},${r.y},${r.width},${r.height}`
      }).join(';') + document.body.textContent
    const start = performance.now()
    let last = ''
    let since = start
    // Gives up after 3s and scans what is there: something never comes to rest.
    while (performance.now() - start < 3000) {
      for (const a of document.getAnimations()) {
        if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish()
        else {
          a.pause()
          a.currentTime = 500
        }
      }
      await frame()
      const now = snapshot()
      if (now !== last) [last, since] = [now, performance.now()]
      else if (performance.now() - since >= 150) return
    }
  })
}

async function check(page: Page, name: string, found: string[], seen: Set<string>) {
  await settle(page)
  const findings = await page.evaluate(scan)
  for (const f of findings) {
    const key = `${f.kind} ${f.where} ${f.text}`
    if (!seen.has(key)) {
      seen.add(key)
      found.push(`[${f.kind}] ${name}: ${f.where} "${f.text}" (${f.detail})`)
    }
  }
}

for (const lang of ['ko', 'en'] as const) {
  test(`no clipped text, ${lang}`, async ({ page }) => {
    test.setTimeout(120_000)
    const found: string[] = []
    const seen = new Set<string>()
    await page.addInitScript((l) => localStorage.setItem('subsift-locale', l), lang)

    // First-run screens (no data yet).
    for (const hash of ['welcome', 'guide', 'upload']) {
      await page.goto(`/#${hash}`)
      await check(page, `#${hash}`, found, seen)
    }

    // With data. Import through the real file input; the fixture is Korean data in either language.
    await page.goto('/#upload')
    await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
    await page.getByTestId('music-exclude').click()
    await expect(page.locator('[data-slot=card]').first()).toBeVisible({ timeout: 30_000 })
    await page.waitForFunction(() => document.querySelector('button') !== null)
    await check(page, '#upload (done)', found, seen)

    // The app picks the screen from the hash on load, so reload and wait until it has settled.
    const open = async (hash: string) => {
      await page.goto(`/#${hash}`)
      await page.reload()
      await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#${hash}`)
    }
    for (const hash of ['summary', 'insights']) {
      await open(hash)
      await check(page, `#${hash}`, found, seen)
    }
    await open('summary')
    await page
      .getByRole('button', { name: lang === 'ko' ? '설정' : 'Settings' })
      .first()
      .click()
    await check(page, '#settings', found, seen)
    await open('summary')
    await page.getByRole('button', { name: lang === 'ko' ? '시작하기' : 'Start' }).click()
    await check(page, '#plan', found, seen)

    // Deck: from the plan screen with every card.
    await page.getByRole('radio', { name: lang === 'ko' ? '전부 넘기기' : 'Swipe all' }).click()
    await check(page, '#plan (all)', found, seen)
    await page
      .getByRole('button', { name: lang === 'ko' ? /^카드 \d+장 넘기기$/ : /^Swipe \d+ cards?$/ })
      .click()
    await expect(page.locator('[data-top]')).toBeVisible()
    await check(page, '#deck', found, seen)

    // Decide every card by keyboard so Result is reachable, sampling a few cards on the way.
    for (let i = 0; i < 200 && (await page.locator('[data-top]').count()) > 0; i++) {
      const before = await page.locator('[data-top] .title').first().innerText()
      if (i < 3) await check(page, `#deck card ${i}`, found, seen)
      await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight')
      await expect
        .poll(async () =>
          (await page.locator('[data-top] .title').count()) === 0
            ? null
            : await page.locator('[data-top] .title').first().innerText(),
        )
        .not.toBe(before)
    }
    await check(page, '#result', found, seen)

    expect(found, `Clipped or off-screen text (${found.length})`).toEqual([])
  })
}

test('the detector itself finds cut-off text', async ({ page }) => {
  await page.setContent(`
    <body style="margin:0">
      <p id="a" style="width:80px;overflow:hidden;white-space:nowrap">A long label that does not fit</p>
      <p id="b" style="width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Another long label</p>
      <p id="c" data-truncate style="width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Allowed to truncate</p>
      <div id="d" style="width:100px;height:20px;overflow:hidden"><span style="display:block;margin-top:30px">Pushed out of its box</span></div>
      <p id="e" style="position:absolute;left:-200px">Left of the screen</p>
      <div style="width:80px;overflow:auto;white-space:nowrap"><span>Scrollers are fine, long text here</span></div>
      <p class="sr-only" style="width:1px;height:1px;overflow:hidden;white-space:nowrap">Screen reader only</p>
      <p style="width:80px">Wrapped text is fine because it wraps onto lines</p>
      <select style="width:80px"><option>Ok</option><option>An option too long for it</option></select>
      <select><option>A select sized to its longest option</option></select>
    </body>`)
  const found = await page.evaluate(scan)
  const hit = (kind: string, text: string) =>
    found.some((f) => f.kind === kind && f.text.startsWith(text))
  expect(hit('clipped', 'A long label')).toBe(true)
  expect(hit('ellipsis', 'Another long')).toBe(true)
  expect(hit('clipped', 'Pushed out')).toBe(true)
  expect(hit('offscreen', 'Left of')).toBe(true)
  expect(hit('select', 'An option too long')).toBe(true)
  expect(
    found.some((f) => /Allowed|Scrollers|Screen reader|Wrapped|^Ok$|sized to/.test(f.text)),
  ).toBe(false)
})

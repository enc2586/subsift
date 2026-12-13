import { readFileSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import { startAll } from './plan'
import { ORIGIN } from './ports'

const FIXTURES = new URL('../tests/fixtures/', import.meta.url).pathname
const expected = JSON.parse(readFileSync(`${FIXTURES}expected.json`, 'utf8')) as {
  subscriptionIds: string[]
}
const KO_ZIP = `${FIXTURES}takeout-ko.zip`

const FAKE_TOKEN = 'fake-e2e-access-token-not-real'
const FAKE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
const GIS_URL = 'https://accounts.google.com/gsi/client'
const SUBS_URL = 'https://www.googleapis.com/youtube/v3/subscriptions'
const SCOPE = 'https://www.googleapis.com/auth/youtube'

/** Origins the OAuth flow may reach (SPEC 개인정보 제약 2). Asserted after every test. */
const ALLOWED = new Set([
  ORIGIN,
  'https://accounts.google.com',
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com',
])

const test = base.extend<{ origins: string[] }>({
  origins: [
    async ({ context, page }, use) => {
      void page
      const origins: string[] = []
      context.on('request', (r) => {
        if (!/^(data|blob|about):/.test(r.url())) origins.push(new URL(r.url()).origin)
      })
      await use(origins)
      expect([...new Set(origins)].filter((o) => !ALLOWED.has(o))).toEqual([])
    },
    { auto: true },
  ],
})

declare global {
  interface Window {
    __installFakeGis?: () => void
    __revoked?: string[]
    __tokenRequests?: number
  }
}

type DeleteReply = (n: number) => { status: number; body?: unknown }

/**
 * Fakes Google: the GIS script (served only when the app requests it) installs a fake
 * `google.accounts.oauth2`; subscriptions.list/delete are answered here and recorded.
 */
async function fakeGoogle(page: Page, opts: { onDelete?: DeleteReply } = {}) {
  const state = {
    gisLoads: 0,
    lists: 0,
    deletes: [] as string[],
    onDelete: opts.onDelete ?? ((): ReturnType<DeleteReply> => ({ status: 204 })),
  }
  await page.addInitScript(
    ({ token, scope }) => {
      window.__revoked = []
      window.__tokenRequests = 0
      interface Cfg {
        callback: (r: { access_token: string; expires_in: number; scope: string }) => void
      }
      window.__installFakeGis = () => {
        ;(window as unknown as { google: unknown }).google = {
          accounts: {
            oauth2: {
              initTokenClient: (cfg: Cfg) => ({
                requestAccessToken: () => {
                  window.__tokenRequests = (window.__tokenRequests ?? 0) + 1
                  setTimeout(
                    () => cfg.callback({ access_token: token, expires_in: 3599, scope }),
                    20,
                  )
                },
              }),
              revoke: (t: string, done?: () => void) => {
                window.__revoked?.push(t)
                done?.()
              },
            },
          },
        }
      }
    },
    { token: FAKE_TOKEN, scope: SCOPE },
  )
  await page.route(GIS_URL, async (route) => {
    state.gisLoads++
    await route.fulfill({ contentType: 'text/javascript', body: 'window.__installFakeGis()' })
  })
  await page.route(`${SUBS_URL}**`, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    expect(req.headers()['authorization']).toBe(`Bearer ${FAKE_TOKEN}`)
    if (req.method() === 'DELETE') {
      const id = url.searchParams.get('id') ?? ''
      state.deletes.push(id)
      const r = state.onDelete(state.deletes.length)
      await route.fulfill({
        status: r.status,
        contentType: 'application/json',
        body: r.body === undefined ? '' : JSON.stringify(r.body),
      })
      return
    }
    state.lists++
    // Two pages: 25 + the rest.
    const all = expected.subscriptionIds
    const second = url.searchParams.get('pageToken') === 'PAGE2'
    const slice = second ? all.slice(25) : all.slice(0, 25)
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        ...(second ? {} : { nextPageToken: 'PAGE2' }),
        items: slice.map((ch) => ({
          id: `sub-${ch}`,
          snippet: { resourceId: { kind: 'youtube#channel', channelId: ch } },
        })),
      }),
    })
  })
  return state
}

async function setClientId(page: Page) {
  await page.evaluate(async (clientId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('subsift')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite')
      const store = tx.objectStore('settings')
      const get = store.get('settings')
      get.onsuccess = () => {
        store.put({ ...(get.result as object | undefined), oauthClientId: clientId }, 'settings')
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, FAKE_CLIENT_ID)
}

/** Imports the fixture, unsubs the first 3 cards and keeps the rest; returns unsub titles. */
async function toResultWithThreeUnsubs(page: Page): Promise<string[]> {
  await page.goto('/#upload')
  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await setClientId(page)
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
  const title = page.locator('[data-top] .title')
  await expect(title).toBeVisible()
  const unsubbed: string[] = []
  for (let i = 0; ; i++) {
    if ((await title.count()) === 0) break
    const t = await title.first().innerText()
    if (i < 3) unsubbed.push(t)
    await page.keyboard.press(i < 3 ? 'ArrowLeft' : 'ArrowRight')
    await expect
      .poll(async () => ((await title.count()) === 0 ? null : await title.first().innerText()))
      .not.toBe(t)
  }
  await expect(page.getByRole('heading', { name: '정리 완료' })).toBeVisible()
  return unsubbed
}

/** Every place the token must not be: Web Storage, the URL, and every IndexedDB store. */
async function tokenTraces(page: Page): Promise<string[]> {
  return page.evaluate(async (token) => {
    const found: string[] = []
    const scan = (where: string, s: string) => {
      if (s.includes(token)) found.push(where)
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? ''
      scan(`localStorage:${k}`, k + (localStorage.getItem(k) ?? ''))
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i) ?? ''
      scan(`sessionStorage:${k}`, k + (sessionStorage.getItem(k) ?? ''))
    }
    scan('url', location.href)
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open(info.name!)
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      for (const name of Array.from(db.objectStoreNames)) {
        const all = await new Promise<unknown[]>((resolve, reject) => {
          const r = db.transaction(name).objectStore(name).getAll()
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => reject(r.error)
        })
        scan(`idb:${info.name}/${name}`, JSON.stringify(all))
      }
      db.close()
    }
    return found
  }, FAKE_TOKEN)
}

const panel = (page: Page) =>
  page.locator('section', {
    has: page.getByRole('heading', { name: 'YouTube에서 바로 구독 취소하기' }),
  })
const doneItems = (page: Page) => panel(page).locator('li[data-status=done]')
const revoked = (page: Page) => page.evaluate(() => window.__revoked ?? [])

test('cancel sends no DELETE; confirm unsubscribes 3, locks them, revokes the token', async ({
  page,
}) => {
  const google = await fakeGoogle(page)
  const unsubbed = await toResultWithThreeUnsubs(page)
  // GIS is never loaded before the user presses the button.
  expect(google.gisLoads).toBe(0)

  const start = panel(page).getByRole('button', { name: 'YouTube에서 구독 취소하기' })
  await start.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading')).toHaveText('3개 채널 구독을 취소해요')
  for (const t of unsubbed) await expect(dialog).toContainText(t)
  await expect(dialog).toContainText('units')
  expect(google.gisLoads).toBe(1)
  expect(google.lists).toBe(2)

  // 취소 in the dialog: nothing is deleted, token revoked.
  await dialog.getByRole('button', { name: '취소', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(panel(page)).toContainText('아무 채널도 구독 취소하지 않았어요')
  expect(google.deletes).toEqual([])
  await expect.poll(() => revoked(page)).toEqual([FAKE_TOKEN])

  // Again, this time 확인.
  await start.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '확인' }).click()
  await expect(doneItems(page)).toHaveCount(3)
  await expect(panel(page)).toContainText('3개 채널 구독을 취소했어요')
  expect(google.deletes).toHaveLength(3)
  expect(new Set(google.deletes).size).toBe(3)
  for (const id of google.deletes) expect(id).toMatch(/^sub-UC[\w-]{22}$/)
  await expect.poll(() => revoked(page)).toEqual([FAKE_TOKEN, FAKE_TOKEN])

  // Re-subscribe links: channel URL, new tab, no opener/referrer.
  const links = doneItems(page).getByRole('link', { name: '다시 구독하려면 채널 열기' })
  await expect(links).toHaveCount(3)
  for (const a of await links.all()) {
    await expect(a).toHaveAttribute('href', /^https:\/\/www\.youtube\.com\/channel\/UC/)
    await expect(a).toHaveAttribute('target', '_blank')
    await expect(a).toHaveAttribute('rel', 'noopener noreferrer')
  }
  await expect(start).toBeDisabled() // nothing left to unsubscribe

  // Done channels cannot be undone: 결정 취소 is refused, the row stays.
  const rows = page.locator('ul.rows > li')
  await expect(rows).toHaveCount(3)
  const cancel = rows.first().getByRole('button', { name: '결정 취소' })
  if ((await cancel.count()) > 0) await cancel.click()
  await page.waitForTimeout(200)
  await expect(rows).toHaveCount(3)

  expect(await tokenTraces(page)).toEqual([])
  await page.reload()
  await expect(doneItems(page)).toHaveCount(3)
  expect(await tokenTraces(page)).toEqual([])
})

test('quotaExceeded on the 2nd delete leaves 2 pending; resumes after reload', async ({ page }) => {
  let quotaHit = false
  const google = await fakeGoogle(page, {
    onDelete: (n) => {
      if (n === 2 && !quotaHit) {
        quotaHit = true
        return {
          status: 403,
          body: { error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } },
        }
      }
      return { status: 204 }
    },
  })
  await toResultWithThreeUnsubs(page)

  await panel(page).getByRole('button', { name: 'YouTube에서 구독 취소하기' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '확인' }).click()
  await expect(panel(page)).toContainText(
    '오늘 할당량을 다 써서 2개가 남았어요. 내일(태평양 시간 자정 이후) 이어서 하세요.',
  )
  await expect(doneItems(page)).toHaveCount(1)
  expect(google.deletes).toHaveLength(2)
  await expect.poll(() => revoked(page)).toEqual([FAKE_TOKEN])
  expect(await tokenTraces(page)).toEqual([])

  // Next session: pending rows survive the reload.
  await page.reload()
  const resume = panel(page).getByRole('button', { name: '남은 2개 이어서 구독 취소하기' })
  await expect(resume).toBeVisible()
  expect(await tokenTraces(page)).toEqual([])
  await resume.click()
  await expect(dialog.getByRole('heading')).toHaveText('2개 채널 구독을 취소해요')
  await dialog.getByRole('button', { name: '확인' }).click()
  await expect(doneItems(page)).toHaveCount(3)
  expect(google.deletes).toHaveLength(4)
  // The quota-failed subscription is retried; the first one is not deleted twice.
  expect(google.deletes[2]).toBe(google.deletes[1])
  expect(google.deletes.slice(1)).not.toContain(google.deletes[0])
  await expect.poll(() => revoked(page)).toEqual([FAKE_TOKEN])
  expect(await tokenTraces(page)).toEqual([])
})

test('quota used up: unsubscribe by hand, which the next run leaves out', async ({ page }) => {
  let quotaHit = false
  const google = await fakeGoogle(page, {
    onDelete: () => {
      if (!quotaHit) {
        quotaHit = true
        return {
          status: 403,
          body: { error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } },
        }
      }
      return { status: 204 }
    },
  })
  await toResultWithThreeUnsubs(page)

  await panel(page).getByRole('button', { name: 'YouTube에서 구독 취소하기' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  const notice = panel(page).getByText('오늘 쓸 수 있는 YouTube 할당량을 다 썼어요')
  await expect(notice).toBeVisible()
  await expect(panel(page)).toContainText('남은 3개는 내일 이어서 하거나')

  // The way out: the manual steps, then "취소했어요" on one channel.
  await expect(page.getByRole('heading', { name: 'YouTube에서 구독 취소하는 법' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: '직접 구독 취소하기' }).click()
  const howTo = page.getByRole('heading', { name: 'YouTube에서 구독 취소하는 법' })
  await expect(howTo).toBeFocused()
  const mark = page.locator('ul.rows > li').first().getByRole('button', { name: '취소했어요' })
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('3개 중 1개 취소함')).toBeVisible()
  await expect(panel(page)).toContainText('남은 2개는 내일 이어서 하거나')
  const resume = panel(page).getByRole('button', { name: '남은 2개 이어서 구독 취소하기' })
  await expect(resume).toBeVisible()

  // Same quota day after a reload: the notice and the mark are still there.
  await page.reload()
  await expect(notice).toBeVisible()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')

  // Quota is back: the run skips the hand-marked channel, and the notice goes away.
  await resume.click()
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('2개 채널 구독을 취소해요')
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  await expect(doneItems(page)).toHaveCount(2)
  expect(google.deletes).toHaveLength(3)
  await expect(notice).toHaveCount(0)
  await expect(page.getByText('3개 중 3개 취소함')).toBeVisible()
})

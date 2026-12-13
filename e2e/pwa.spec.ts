/**
 * Production build (vite preview from dist-e2e/, see e2e/ports.ts): CSP meta, manifest, service worker and offline use.
 */
import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { startAll } from './plan'
import { PREVIEW_ORIGIN as ORIGIN } from './ports'

const KO_ZIP = new URL('../tests/fixtures/takeout-ko.zip', import.meta.url).pathname

test.use({ baseURL: ORIGIN })

function watchCsp(context: BrowserContext): string[] {
  const violations: string[] = []
  context.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(m.text())
  })
  return violations
}

async function waitForController(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 15_000,
  })
}

test('CSP meta matches SPEC and the built app runs without violations', async ({
  page,
  context,
}) => {
  const violations = watchCsp(context)
  const requests: string[] = []
  context.on('request', (r) => requests.push(r.url()))

  await page.goto('/#upload')
  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content')
  const directives = Object.fromEntries(
    (csp ?? '').split(';').map((d) => {
      const [k, ...v] = d.trim().split(/\s+/)
      return [k, v.join(' ')]
    }),
  )
  expect(directives['connect-src']).toBe(
    "'self' https://www.googleapis.com https://oauth2.googleapis.com",
  )
  expect(directives['script-src']).toBe("'self' https://accounts.google.com")
  expect(directives['img-src']).toBe(
    "'self' data: https://yt3.ggpht.com https://*.googleusercontent.com https://i.ytimg.com",
  )
  expect(directives['default-src']).toBe("'self'")

  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await startAll(page)
  await expect(page.locator('[data-top]')).toBeVisible()

  expect(violations, 'CSP violations').toEqual([])
  const external = requests.filter((u) => !/^(data|blob):/.test(u) && !u.startsWith(ORIGIN))
  expect(external, 'external network requests').toEqual([])
})

test('manifest is installable: fields and icons resolve', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  const manifestUrl = new URL(href!, page.url())
  const manifest = await (await request.get(manifestUrl.href)).json()
  expect(manifest).toMatchObject({ short_name: 'Subsift', display: 'standalone', start_url: './' })
  const purposes = new Set<string>()
  for (const icon of manifest.icons as { src: string; sizes: string; purpose: string }[]) {
    const res = await request.get(new URL(icon.src, manifestUrl).href)
    expect(res.status(), icon.src).toBe(200)
    expect(res.headers()['content-type']).toContain('image/png')
    purposes.add(`${icon.sizes} ${icon.purpose}`)
  }
  expect([...purposes]).toEqual(
    expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']),
  )
})

test('service worker: app shell works offline, only same-origin shell is cached', async ({
  page,
  context,
}) => {
  await page.goto('/#upload')
  await waitForController(page)

  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.locator('input[type=file]').first()).toBeAttached()
    // The parse worker chunk comes from the cache too.
    await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
    await page.getByTestId('music-exclude').click()
    await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
      timeout: 30_000,
    })
  } finally {
    await context.setOffline(false)
  }

  const cached = await page.evaluate(async () => {
    const urls: string[] = []
    for (const key of await caches.keys()) {
      for (const req of await (await caches.open(key)).keys()) urls.push(req.url)
    }
    return urls
  })
  expect(cached.length).toBeGreaterThan(0)
  expect(cached.filter((u) => !u.startsWith(ORIGIN))).toEqual([])
  expect(cached.filter((u) => /dev\.html|\/dev-|\.map$/.test(u))).toEqual([])
})

test('service worker: fonts are cached on use, not precached', async ({ page }) => {
  await page.goto('/#upload')
  await waitForController(page)
  const shell = await page.evaluate(async () => {
    const keys = await caches.keys()
    const name = keys.find((k) => k.startsWith('subsift-shell-'))!
    return (await (await caches.open(name)).keys()).map((r) => r.url)
  })
  expect(shell.filter((u) => u.endsWith('.woff2'))).toEqual([])
  // Under the worker's control, the fonts the page renders with land in the font cache.
  await page.reload()
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() =>
      page.evaluate(async () => (await (await caches.open('subsift-fonts')).keys()).length),
    )
    .toBeGreaterThan(0)
})

test('service worker: a 5xx from a proxy in front (server down) still opens the app', async ({
  page,
  context,
}) => {
  await page.goto('/#upload')
  await waitForController(page)
  // What tailscale serve / nginx return when the app server behind them is not running.
  await context.route(`${ORIGIN}/`, (route) =>
    route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }),
  )
  await page.reload()
  await expect(page.locator('input[type=file]').first()).toBeAttached()
})

test('version.json matches the running build, is not cached, and Settings reports it', async ({
  page,
}) => {
  await page.goto('/#upload')
  await waitForController(page)
  const served = await page.evaluate(async () => (await fetch('./version.json')).json())
  expect(served.id).toMatch(/^\S+-[0-9a-z]+$/)

  const cached = await page.evaluate(async () => {
    const urls: string[] = []
    for (const key of await caches.keys()) {
      for (const req of await (await caches.open(key)).keys()) urls.push(req.url)
    }
    return urls
  })
  expect(cached.filter((u) => /version\.json/.test(u))).toEqual([])

  await page.locator('input[type=file]').first().setInputFiles(KO_ZIP)
  await page.getByTestId('music-exclude').click()
  await expect(page.getByRole('heading', { name: '불러오기 완료' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: '다음' }).click()
  await page.getByRole('button', { name: '설정' }).click()
  await expect(page.getByTestId('build')).toContainText(served.commit)
  await expect(page.getByText('최신 버전이에요.')).toBeVisible()
})

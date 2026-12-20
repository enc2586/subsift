// The registrar: adds queued test-user requests (cloud/testers.ts) in Google Cloud Console, since
// Google has no API for an OAuth consent screen's test users. It drives the Console's
// "Audience" page in a headless Chromium with a saved Google session, next to the server on the
// same machine and SQLite file. docs/OAUTH.md "지인 테스트용" has the setup.
//
//   node cloud/registrar.ts login          Sign in once in a browser window; saves the session
//   node cloud/registrar.ts check          Opens the page and finds the controls; adds no one
//   node cloud/registrar.ts run            Works the queue until stopped (systemd, Docker)
//   node cloud/registrar.ts list           The requests (prints emails: operator only)
//   node cloud/registrar.ts retry [email]  Puts failed requests back in the queue
//   node cloud/registrar.ts done <email>   Marks one added (after adding it by hand)
//   node cloud/registrar.ts remove <email> Deletes a request (remove it in Google Cloud too)
//
// Environment: DATA_DIR (the server's), GCP_PROJECT_ID, DISCORD_WEBHOOK_URL, REGISTRAR_STATE
// (default DATA_DIR/registrar-state.json), REGISTRAR_POLL_S (default 30), REGISTRAR_CHANNEL
// (a browser channel such as chrome, for login).
//
// The saved session is the operator's Google sign-in: keep the file 600, on this machine only. Use
// a Google account that can do nothing but edit the OAuth consent screen of this one project.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import type { BrowserContext, Page } from 'playwright-core'
import { normalizeEmail } from '../src/lib/cloud-api.ts'
import { createNotify, discordWebhook } from './discord.ts'
import { SessionExpired, StepError, processQueue } from './registrar-queue.ts'
import type { Register } from './registrar-queue.ts'
import { openStore } from './store.ts'

const PROJECT_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
/** After the session expired: check again this rarely (the operator was told once). */
const EXPIRED_WAIT_MS = 30 * 60_000
/** After the browser itself failed (launch, crash). */
const CRASH_WAIT_MS = 5 * 60_000
const PAGE_TIMEOUT_MS = 60_000
const LOGIN_TIMEOUT_MS = 10 * 60_000

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const env = process.env
const warnings: string[] = []
const dataDir = path.resolve(env.DATA_DIR?.trim() || 'data')
const statePath = path.resolve(
  env.REGISTRAR_STATE?.trim() || path.join(dataDir, 'registrar-state.json'),
)
const pollMs = Math.max(5, Number(env.REGISTRAR_POLL_S) || 30) * 1000
const notify = createNotify(discordWebhook(env.DISCORD_WEBHOOK_URL, warnings), log)
for (const w of warnings) log(`warning: ${w}`)

function project(): string {
  const id = env.GCP_PROJECT_ID?.trim() ?? ''
  if (!PROJECT_RE.test(id))
    fail('Set GCP_PROJECT_ID to the Google Cloud project id (not its number).')
  return id
}

/** The consent screen's Audience page, in English so the controls have known names. */
const audienceUrl = (id: string) =>
  `https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(id)}&hl=en`

const signInPage = (page: Page) => new URL(page.url()).hostname === 'accounts.google.com'

async function saveState(context: BrowserContext): Promise<void> {
  mkdirSync(path.dirname(statePath), { recursive: true })
  const state = await context.storageState()
  writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 })
  chmodSync(statePath, 0o600)
}

/** A screenshot of the last failure, for the operator (it shows the Console's test users). */
async function snapshot(page: Page, name: string): Promise<void> {
  const file = path.join(dataDir, name)
  try {
    await page.screenshot({ path: file, fullPage: true })
    chmodSync(file, 0o600)
  } catch {
    // The page is gone; nothing to show.
  }
}

async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof SessionExpired) throw e
    throw new StepError(name)
  }
}

/** Opens the Audience page; throws SessionExpired on Google's sign-in page. */
async function openAudience(page: Page, id: string): Promise<void> {
  await step('load', () =>
    page.goto(audienceUrl(id), { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT_MS }),
  )
  const heading = page.getByText('Test users', { exact: true }).first()
  await Promise.race([
    heading.waitFor({ timeout: PAGE_TIMEOUT_MS }).catch(() => {}),
    page.waitForURL((u) => u.hostname === 'accounts.google.com', { timeout: PAGE_TIMEOUT_MS }),
  ]).catch(() => {})
  if (signInPage(page)) throw new SessionExpired()
  await step('find test users', () => heading.waitFor({ timeout: 5000 }))
}

const addButton = (page: Page) => page.getByRole('button', { name: /add users/i }).first()
const emailInput = (page: Page) =>
  page.getByRole('textbox', { name: /email/i }).or(page.getByPlaceholder(/email/i)).last()
const saveButton = (page: Page) => page.getByRole('button', { name: /^\s*save\s*$/i }).last()
const listed = async (page: Page, email: string) =>
  (await page.getByText(email, { exact: true }).count()) > 0

function registerOn(page: Page, id: string): Register {
  return async (email) => {
    try {
      await openAudience(page, id)
      if (await listed(page, email)) return
      await step('add users', () => addButton(page).click({ timeout: 15_000 }))
      const input = emailInput(page)
      await step('email field', () => input.fill(email, { timeout: 15_000 }))
      await input.press('Enter')
      const save = saveButton(page)
      await step('save', () => save.click({ timeout: 15_000 }))
      // Done when the email shows in the list or the panel closes; a red alert means Google said no.
      await step('saved', () =>
        Promise.race([
          page.getByText(email, { exact: true }).first().waitFor({ timeout: 30_000 }),
          save.waitFor({ state: 'detached', timeout: 30_000 }),
        ]),
      )
      const alert = page.getByRole('alert').filter({ hasText: /error|fail|limit|invalid/i })
      if (await alert.count()) throw new StepError('google refused')
    } catch (e) {
      if (!(e instanceof SessionExpired)) await snapshot(page, 'registrar-error.png')
      throw e
    }
  }
}

async function launch(headless = true) {
  const browser = await chromium.launch({
    headless,
    channel: headless ? undefined : env.REGISTRAR_CHANNEL?.trim() || undefined,
    // Google's sign-in refuses browsers that announce automation.
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled'],
  })
  // Headless Chromium says "HeadlessChrome"; look like the desktop browser it is.
  const version = browser.version()
  const userAgent = headless
    ? `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`
    : undefined
  return { browser, userAgent }
}

async function withPage<T>(fn: (page: Page, context: BrowserContext) => Promise<T>): Promise<T> {
  const { browser, userAgent } = await launch()
  try {
    const context = await browser.newContext({
      storageState: statePath,
      userAgent,
      locale: 'en-US',
    })
    const page = await context.newPage()
    const out = await fn(page, context)
    // Google refreshes cookies as they are used; keep the fresh ones.
    if (!signInPage(page)) await saveState(context)
    return out
  } finally {
    await browser.close()
  }
}

async function login(): Promise<void> {
  const id = project()
  const { browser } = await launch(false)
  try {
    const context = await browser.newContext({ locale: 'en-US' })
    const page = await context.newPage()
    await page.goto(audienceUrl(id))
    console.log('Sign in to Google in the browser window. Waiting for the Audience page…')
    await page.waitForURL(
      (u) => u.hostname === 'console.cloud.google.com' && u.pathname.startsWith('/auth/audience'),
      { timeout: LOGIN_TIMEOUT_MS },
    )
    await page
      .getByText('Test users', { exact: true })
      .first()
      .waitFor({ timeout: LOGIN_TIMEOUT_MS })
    await saveState(context)
    console.log(`Saved the session to ${statePath} (600). Copy it to the server's DATA_DIR.`)
  } finally {
    await browser.close()
  }
}

async function check(): Promise<void> {
  const id = project()
  await withPage(async (page) => {
    try {
      await openAudience(page, id)
    } catch (e) {
      await snapshot(page, 'registrar-check.png')
      if (e instanceof SessionExpired) fail('The saved session is signed out: run login again.')
      fail(`Could not open the Audience page (${(e as Error).message}). See registrar-check.png.`)
    }
    console.log('ok   Audience page, "Test users"')
    const add = await addButton(page).count()
    console.log(`${add ? 'ok ' : 'MISSING'}  "Add users" button`)
    await snapshot(page, 'registrar-check.png')
    if (!add) process.exitCode = 1
  })
}

async function run(): Promise<void> {
  const id = project()
  const store = openStore(path.join(dataDir, 'cloud.sqlite'))
  let stopping = false
  let wake = () => {}
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms)
      wake = () => (clearTimeout(t), resolve())
    })
  const stop = () => {
    stopping = true
    wake()
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)

  log(`registrar: watching the queue every ${pollMs / 1000}s`)
  let expiredTold = false
  let crashTold = false
  while (!stopping) {
    let wait = pollMs
    if (store.testers('pending', 1).length) {
      try {
        const result = await withPage((page) =>
          processQueue({ store, register: registerOn(page, id), notify, log }),
        )
        crashTold = false
        if (result.expired) {
          log('registrar: the Google session expired')
          if (!expiredTold) {
            notify(
              'Google Cloud 로그인이 만료돼서 테스트 사용자를 등록하지 못하고 있어요. ' +
                '`node cloud/registrar.ts login`으로 다시 로그인해 주세요',
            )
          }
          expiredTold = true
          wait = EXPIRED_WAIT_MS
        } else expiredTold = false
      } catch (e) {
        log(`registrar: browser failed (${(e as Error).name})`)
        if (!crashTold) notify('테스트 사용자 등록 브라우저가 멈췄어요. 서버 로그를 확인해 주세요')
        crashTold = true
        wait = CRASH_WAIT_MS
      }
    }
    if (!stopping) await sleep(wait)
  }
  store.close()
  log('registrar: stopped')
}

function emailArg(raw: string | undefined): string {
  const email = normalizeEmail(raw)
  if (!email) fail('Give the Google account email.')
  return email
}

async function main(): Promise<void> {
  const [cmd, arg] = process.argv.slice(2)
  if (cmd === 'login') return login()
  if (cmd === 'check') return check()
  if (cmd === 'run') return run()
  const store = openStore(path.join(dataDir, 'cloud.sqlite'))
  try {
    if (cmd === 'list') {
      const rows = store.testers()
      for (const r of rows) {
        const at = new Date(r.requestedAt).toISOString().slice(0, 16).replace('T', ' ')
        console.log(`${r.status.padEnd(8)} ${String(r.attempts).padStart(2)}  ${at}  ${r.email}`)
      }
      const c = store.testerCounts()
      console.log(
        `${rows.length} requests: ${c.added} added, ${c.pending} pending, ${c.failed} failed`,
      )
    } else if (cmd === 'retry') {
      const rows = arg ? [store.tester(emailArg(arg))] : store.testers('failed')
      let n = 0
      for (const r of rows) {
        if (r?.status !== 'failed') continue
        store.queueTester(r.email, Date.now())
        n++
      }
      console.log(`${n} back in the queue`)
    } else if (cmd === 'done') {
      const email = emailArg(arg)
      if (!store.tester(email)) fail('No such request.')
      store.setTester(email, 'added', Date.now(), store.tester(email)!.attempts)
      console.log('Marked added.')
    } else if (cmd === 'remove') {
      const removed = store.removeTester(emailArg(arg))
      console.log(
        removed ? 'Removed. Remove it from Google Cloud test users too.' : 'No such request.',
      )
    } else {
      fail(
        'Usage: node cloud/registrar.ts login|check|run|list|retry [email]|done <email>|remove <email>',
      )
    }
  } finally {
    store.close()
  }
}

await main()

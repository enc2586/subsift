import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../cloud/config.ts'
import { DELETE_COST } from '../../src/lib/cloud-api.ts'

type Env = Record<string, string>

/** KEY=value lines of an env file, comments and blanks left out. */
function envFile(file: string): Env {
  const env: Env = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim())
    if (m) env[m[1]] = m[2]
  }
  return env
}

/** The `environment:` block of deploy/compose.yml (`  NAME: value` lines). */
function composeEnvironment(): Env {
  const text = readFileSync('deploy/compose.yml', 'utf8')
  const block = /\n {4}environment:\n((?: {6}[A-Z_]+: .*\n)+)/.exec(text)
  expect(block).not.toBeNull()
  const env: Env = {}
  for (const m of block![1].matchAll(/^ {6}([A-Z_]+): (.*)$/gm)) env[m[1]] = m[2].trim()
  return env
}

/** What the placeholders in an example file stand for: obviously fake values. */
const FILLED: Env = {
  YT_API_KEY: 'test-key',
  OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  OAUTH_CLIENT_SECRET: 'test-secret',
  TESTER_PASSCODE: 'test-passcode',
  DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/test-token',
}

describe('quota split', () => {
  it('gives bulk unsubscribe what lookups leave of the project by default', () => {
    const { config, warnings } = loadConfig({ YT_API_KEY: 'test-key' })
    const a = config.app
    expect([a.projectQuota, a.dailyQuota, a.unsubDailyUnits, a.unsubPerDay]).toEqual([
      10_000, 7000, 3000, 30,
    ])
    expect(warnings).toEqual([])
    const vm = loadConfig({ YT_API_KEY: 'test-key', DAILY_QUOTA: '6000' }).config.app
    expect(vm.unsubDailyUnits).toBe(4000)
    const over = loadConfig({ YT_API_KEY: 'test-key', DAILY_QUOTA: '12000' }).config.app
    expect(over.unsubDailyUnits).toBe(0)
  })

  it('holds the invariants with the defaults', () => {
    const a = loadConfig({ ...FILLED }).config.app
    expect(a.dailyQuota + a.unsubDailyUnits).toBeLessThanOrEqual(a.projectQuota)
    expect(a.unsubPerDay * DELETE_COST).toBeLessThanOrEqual(a.unsubDailyUnits)
  })

  const rows: [string, Env, string | null][] = [
    ['defaults', {}, null],
    [
      'lookups and unsubscribe more than the project',
      { DAILY_QUOTA: '8000', UNSUB_DAILY_UNITS: '3000' },
      'DAILY_QUOTA + UNSUB_DAILY_UNITS is more than PROJECT_QUOTA',
    ],
    ['exactly the project', { DAILY_QUOTA: '8000', UNSUB_DAILY_UNITS: '2000' }, null],
    [
      'one account larger than the share',
      { UNSUB_PER_DAY: '61' },
      'UNSUB_PER_DAY × 50 is more than UNSUB_DAILY_UNITS',
    ],
    ['one account exactly the share', { UNSUB_PER_DAY: '60' }, null],
  ]
  it.each(rows)('%s', (_, env, warning) => {
    const { warnings } = loadConfig({ ...FILLED, ...env })
    const quota = warnings.filter((w) => w.includes('UNSUB_') || w.includes('QUOTA'))
    if (warning) expect(quota.join('\n')).toContain(warning)
    else expect(quota).toEqual([])
  })

  it('checks the per-account share only when bulk unsubscribe is on', () => {
    const { warnings } = loadConfig({ YT_API_KEY: 'test-key', UNSUB_PER_DAY: '1000' })
    expect(warnings).toEqual([])
  })
})

describe('production config checks', () => {
  const PROD: Env = {
    ...FILLED,
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: 'https://subsift.example.com',
    TRUST_PROXY: '1',
    HSTS: '1',
  }
  /** [case, env, error, warning, bulk unsubscribe stays on] */
  const rows: [string, Env, string | null, string | null, boolean][] = [
    ['a complete production setup', PROD, null, null, true],
    ['YT_FAKE', { ...PROD, YT_FAKE: '1' }, 'YT_FAKE must not be set', null, true],
    [
      'no PUBLIC_ORIGIN',
      { ...PROD, PUBLIC_ORIGIN: '' },
      null,
      'PUBLIC_ORIGIN must be an https origin in production: bulk unsubscribe is off',
      false,
    ],
    [
      'plain http PUBLIC_ORIGIN',
      { ...PROD, PUBLIC_ORIGIN: 'http://subsift.example.com' },
      null,
      'PUBLIC_ORIGIN must be an https origin in production: bulk unsubscribe is off',
      false,
    ],
    [
      'no PUBLIC_ORIGIN, no bulk unsubscribe',
      { ...PROD, PUBLIC_ORIGIN: '', OAUTH_CLIENT_ID: '', OAUTH_CLIENT_SECRET: '' },
      null,
      'PUBLIC_ORIGIN must be an https origin in production',
      false,
    ],
    [
      'http on this machine',
      { ...PROD, PUBLIC_ORIGIN: 'http://127.0.0.1:8787', HSTS: '0' },
      null,
      null,
      true,
    ],
    ['HSTS off', { ...PROD, HSTS: '0' }, null, 'HSTS is off for an https PUBLIC_ORIGIN', true],
    [
      'RATE_PER_MINUTE=0',
      { ...PROD, RATE_PER_MINUTE: '0' },
      null,
      'RATE_PER_MINUTE must be an integer of at least 1; using 60',
      true,
    ],
    // Outside production the same settings are a local preview.
    [
      'YT_FAKE and plain http outside production',
      { ...PROD, NODE_ENV: '', YT_FAKE: '1', PUBLIC_ORIGIN: 'http://subsift.example.com' },
      null,
      null,
      true,
    ],
  ]
  it.each(rows)('%s', (_, env, error, warning, unsub) => {
    const { config, warnings, errors } = loadConfig(env)
    if (error) expect(errors.join('\n')).toContain(error)
    else expect(errors).toEqual([])
    if (warning) expect(warnings).toContain(warning)
    else expect(warnings).toEqual([])
    expect(!!config.app.oauthClientId && !!config.app.oauthClientSecret).toBe(unsub)
  })

  it('takes RATE_PER_MINUTE of 1 or more, and never turns 0 into a silent default', () => {
    expect(loadConfig({ RATE_PER_MINUTE: '1' }).config.app.ratePerMinute).toBe(1)
    const zero = loadConfig({ RATE_PER_MINUTE: '0' })
    expect(zero.config.app.ratePerMinute).toBe(60)
    expect(zero.warnings).toContain('RATE_PER_MINUTE must be an integer of at least 1; using 60')
  })

  it('starts the VM with deploy/env.example and compose.yml without a warning', () => {
    const dockerfile = readFileSync('Dockerfile', 'utf8')
    // The image sets NODE_ENV=production, so the production checks run on the VM.
    expect(dockerfile).toMatch(/^ENV NODE_ENV=production /m)
    const env: Env = { NODE_ENV: 'production', ...envFile('deploy/env.example') }
    for (const [k, v] of Object.entries(FILLED)) if (!env[k]) env[k] = v
    const { config, warnings, errors } = loadConfig({ ...env, ...composeEnvironment() })
    expect(errors).toEqual([])
    expect(warnings).toEqual([])
    expect(config.app.hsts).toBe(true)
    expect(config.app.publicOrigin).toMatch(/^https:/)
    expect(config.app.oauthClientId).not.toBe('')
    expect(config.host).toBe('0.0.0.0')
  })

  it('starts with cloud/env.example filled in, with HSTS turned on for production', () => {
    const env = { ...envFile('cloud/env.example'), ...FILLED }
    expect(loadConfig(env)).toMatchObject({ warnings: [], errors: [] })
    const prod = loadConfig({ ...env, NODE_ENV: 'production', HSTS: '1' })
    expect(prod).toMatchObject({ warnings: [], errors: [] })
  })
})

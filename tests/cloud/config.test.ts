import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../cloud/config.ts'
import { DELETE_COST } from '../../src/lib/cloud-api.ts'

type Env = Record<string, string>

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

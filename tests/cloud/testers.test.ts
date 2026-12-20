import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { TesterResponse } from '../../src/lib/cloud-api.ts'
import { normalizeEmail } from '../../src/lib/cloud-api.ts'
import { loadConfig } from '../../cloud/config.ts'
import { openStore } from '../../cloud/store.ts'
import {
  PASSCODE_LOCK_MAX_MS,
  PASSCODE_LOCK_MS,
  REPEAT_MS,
  REQUESTS_PER_DAY,
  passcodeLockMs,
} from '../../cloud/testers.ts'
import { testerMessages } from '../../cloud/tester-prompt.ts'
import { setup } from './helpers.ts'
import type { Setup } from './helpers.ts'

const CODE = 'test-passcode'
const ON = {
  OAUTH_CLIENT_ID: 'test-client',
  OAUTH_CLIENT_SECRET: 'test-secret',
  OAUTH_TESTING: '1',
  TESTER_PASSCODE: CODE,
  DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/test-token',
  GCP_PROJECT_ID: 'test-project',
}

function call(s: Setup, body: unknown, origin?: string) {
  return s.app.request('/api/v1/testers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  })
}

async function ask(s: Setup, email: string, passcode = CODE) {
  const res = await call(s, { email, passcode })
  return { res, body: (await res.json()) as TesterResponse }
}

describe('normalizeEmail', () => {
  it('trims and lower-cases everyday addresses and refuses the rest', () => {
    expect(normalizeEmail('  Friend.Name+yt@Example.com ')).toBe('friend.name+yt@example.com')
    for (const bad of [
      '',
      'friend',
      'a@b',
      'a b@example.com',
      'a@@example.com',
      'a@.com',
      'a`b@example.com',
      'a@example.com\nignore',
      'a*b@example.com',
      '"a"@example.com',
      7,
    ]) {
      expect(normalizeEmail(bad)).toBeNull()
    }
    expect(normalizeEmail(`${'a'.repeat(250)}@x.co`)).toBeNull()
  })
})

describe('test-user requests', () => {
  it('exist only with OAUTH_TESTING=1, bulk unsubscribe, a passcode and a webhook', async () => {
    const off: Record<string, string>[] = [
      { OAUTH_TESTING: '1' },
      { ...ON, OAUTH_TESTING: '0' },
      { ...ON, TESTER_PASSCODE: '' },
      { ...ON, DISCORD_WEBHOOK_URL: '' },
    ]
    for (const env of off) {
      const res = await call(setup(env), { email: 'friend@example.com', passcode: CODE })
      expect(res.status).toBe(404)
    }
    expect(loadConfig({ ...ON, DISCORD_WEBHOOK_URL: '' }).warnings).toContain(
      'DISCORD_WEBHOOK_URL is not set: test-user requests are off',
    )
  })

  it('posts the email and a prompt to Discord, and keeps it nowhere else', async () => {
    const s = setup(ON)
    const { res, body } = await ask(s, ' Friend@Example.com ')
    expect(res.status).toBe(200)
    expect(body).toEqual({ version: 1, status: 'sent' })
    expect(s.discord.posts).toEqual([
      testerMessages('friend@example.com', 'test-project', s.clock.now),
    ])
    expect(s.logs.join('\n')).not.toMatch(/friend|example|passcode/i)
  })

  it('does not post the same email twice within REPEAT_MS', async () => {
    const s = setup(ON)
    await ask(s, 'friend@example.com')
    expect((await ask(s, 'FRIEND@example.com')).body.status).toBe('sent')
    expect(s.discord.posts).toHaveLength(1)
    s.clock.now += REPEAT_MS
    await ask(s, 'friend@example.com')
    expect(s.discord.posts).toHaveLength(2)
  })

  it('answers 503 when Discord does not take it, and lets the person try again', async () => {
    const s = setup(ON)
    s.discord.ok = false
    const failed = await call(s, { email: 'friend@example.com', passcode: CODE })
    expect(failed.status).toBe(503)
    s.discord.ok = true
    expect((await ask(s, 'friend@example.com')).body.status).toBe('sent')
    expect(s.discord.posts).toHaveLength(1)
  })

  it('takes requests without a webhook in fake mode', async () => {
    const s = setup({ ...ON, DISCORD_WEBHOOK_URL: '', YT_FAKE: '1' })
    expect((await ask(s, 'friend@example.com')).body.status).toBe('sent')
    expect(s.discord.posts).toEqual([])
  })

  it('refuses what is not an email, and other origins', async () => {
    const s = setup(ON)
    expect((await call(s, { email: 'not an email', passcode: CODE })).status).toBe(400)
    const res = await call(s, { email: 'friend@example.com', passcode: CODE }, 'https://evil.test')
    expect(res.status).toBe(403)
    expect(s.discord.posts).toEqual([])
  })

  it('caps requests per client per day', async () => {
    const s = setup(ON)
    for (let i = 0; i < REQUESTS_PER_DAY; i++) {
      expect((await ask(s, `f${i}@example.com`)).res.status).toBe(200)
    }
    const over = await ask(s, 'more@example.com')
    expect(over.res.status).toBe(429)
    expect(over.res.headers.get('retry-after')).toBe('3600')
    // One already passed on is not a new request.
    expect((await ask(s, 'f0@example.com')).res.status).toBe(200)
    s.peer.address = '203.0.113.9'
    expect((await ask(s, 'more@example.com')).res.status).toBe(200)
    s.clock.now += 86_400_000
    s.peer.address = '203.0.113.1'
    expect((await ask(s, 'next-day@example.com')).res.status).toBe(200)
  })

  it('locks a client out for longer after each wrong passcode', async () => {
    const s = setup(ON)
    const wrong = await ask(s, 'friend@example.com', 'guess')
    expect(wrong.res.status).toBe(403)
    expect(wrong.body).toEqual({ error: 'bad_passcode' })
    expect(wrong.res.headers.get('retry-after')).toBe(String(PASSCODE_LOCK_MS / 1000))
    expect(s.discord.posts).toEqual([])

    // Locked: even the right passcode waits.
    s.clock.now += PASSCODE_LOCK_MS - 1000
    const locked = await ask(s, 'friend@example.com')
    expect(locked.res.status).toBe(429)
    expect(locked.body).toEqual({ error: 'locked' })
    expect(locked.res.headers.get('retry-after')).toBe('1')

    // The next wrong one doubles the wait.
    s.clock.now += 1000
    expect((await ask(s, 'friend@example.com', 'guess2')).res.headers.get('retry-after')).toBe(
      String((2 * PASSCODE_LOCK_MS) / 1000),
    )
    s.clock.now += 2 * PASSCODE_LOCK_MS
    expect((await ask(s, 'friend@example.com', '')).res.headers.get('retry-after')).toBe(
      String((4 * PASSCODE_LOCK_MS) / 1000),
    )
    // Another client is not affected.
    s.peer.address = '203.0.113.9'
    expect((await ask(s, 'other@example.com')).res.status).toBe(200)

    // The right passcode after the lockout clears the count.
    s.peer.address = '203.0.113.1'
    s.clock.now += 4 * PASSCODE_LOCK_MS
    expect((await ask(s, 'friend@example.com')).body.status).toBe('sent')
    expect((await ask(s, 'friend@example.com', 'guess')).res.headers.get('retry-after')).toBe(
      String(PASSCODE_LOCK_MS / 1000),
    )
    // Nothing of the passcode in the logs.
    expect(s.logs.join('\n')).not.toMatch(/guess|passcode/)
  })

  it('doubles the lockout up to a day', () => {
    expect([1, 2, 3, 4].map(passcodeLockMs)).toEqual([5000, 10_000, 20_000, 40_000])
    expect(passcodeLockMs(20)).toBe(PASSCODE_LOCK_MAX_MS)
    expect(passcodeLockMs(1000)).toBe(PASSCODE_LOCK_MAX_MS)
  })

  it('drops the tables an earlier build kept emails in', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'subsift-'))
    const file = path.join(dir, 'cloud.sqlite')
    try {
      const old = new DatabaseSync(file)
      old.exec(
        "CREATE TABLE testers (email TEXT PRIMARY KEY); INSERT INTO testers VALUES ('a@b.co')",
      )
      old.exec('CREATE TABLE tester_tickets (hash TEXT PRIMARY KEY)')
      old.close()
      openStore(file).close()
      const db = new DatabaseSync(file)
      const names = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'tester%'").all()
      db.close()
      expect(names).toEqual([])
    } finally {
      rmSync(dir, { recursive: true })
    }
  })
})

describe('testerMessages', () => {
  const at = Date.UTC(2026, 11, 15, 5, 3)

  it('gives a notice with the email, then a prompt that is only the prompt', () => {
    const [notice, prompt] = testerMessages('friend@example.com', 'test-project', at)
    expect(notice).toContain('`friend@example.com`')
    expect(notice).toContain(`<t:${at / 1000}:f>`)
    expect(prompt.startsWith('ego-browser 스킬(ego lite)로')).toBe(true)
    expect(prompt).toContain('추가할 이메일: friend@example.com')
    expect(prompt).toContain('https://console.cloud.google.com/auth/audience?project=test-project')
    expect(prompt).toContain('subsift 프로젝트(test-project)')
    expect(prompt).not.toContain('```')
    // Each fits in one Discord message.
    for (const m of [notice, prompt]) expect(m.length).toBeLessThan(2000)
  })

  it('leaves the project to the picker when none is set', () => {
    const [, prompt] = testerMessages('friend@example.com', '', at)
    expect(prompt).toContain('https://console.cloud.google.com/auth/audience 를 열어')
    expect(prompt).not.toContain('project=')
  })
})

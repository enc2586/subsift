import { describe, expect, it } from 'vitest'
import {
  BATCH,
  MAX_ATTEMPTS,
  SessionExpired,
  StepError,
  processQueue,
} from '../../cloud/registrar-queue.ts'
import type { Register } from '../../cloud/registrar-queue.ts'
import { openStore } from '../../cloud/store.ts'

function rig(register: Register) {
  const store = openStore(':memory:')
  const notices: string[] = []
  const logs: string[] = []
  const run = () =>
    processQueue({
      store,
      register,
      notify: (t) => notices.push(t),
      log: (l) => logs.push(l),
      now: () => 1000,
    })
  return { store, notices, logs, run }
}

describe('registrar queue', () => {
  it('adds the oldest pending requests, a batch at a time', async () => {
    const seen: string[] = []
    const r = rig(async (email) => void seen.push(email))
    for (let i = 0; i < BATCH + 2; i++) r.store.queueTester(`f${i}@example.com`, i)
    r.store.queueTester('done@example.com', 0)
    r.store.setTester('done@example.com', 'added', 0, 1)

    expect(await r.run()).toEqual({ added: BATCH, failed: 0, retried: 0, expired: false })
    expect(seen).toEqual(Array.from({ length: BATCH }, (_, i) => `f${i}@example.com`))
    expect(r.store.tester('f0@example.com')).toMatchObject({ status: 'added', attempts: 1 })
    expect(r.notices).toEqual([`테스트 사용자 ${BATCH}명을 등록했어요 (남은 대기 2건)`])
    expect((await r.run()).added).toBe(2)
  })

  it('retries a failing request and leaves it to the operator after the last try', async () => {
    const r = rig(async () => {
      throw new StepError('save')
    })
    r.store.queueTester('friend@example.com', 0)
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      expect(await r.run()).toMatchObject({ retried: 1, failed: 0 })
      expect(r.store.tester('friend@example.com')).toMatchObject({ status: 'pending', attempts: i })
    }
    expect(r.notices).toEqual([])
    expect(await r.run()).toMatchObject({ retried: 0, failed: 1 })
    expect(r.store.tester('friend@example.com')?.status).toBe('failed')
    expect(r.notices).toHaveLength(1)
    expect(r.logs[0]).toBe('registrar: try 1 failed (step save)')
    // Nothing personal in the notices or the logs, whatever the error said.
    expect([...r.notices, ...r.logs].join('\n')).not.toMatch(/friend|example/)
  })

  it('logs only the name of errors it did not make', async () => {
    const r = rig(async (email) => {
      throw new TypeError(`no element with text ${email}`)
    })
    r.store.queueTester('friend@example.com', 0)
    await r.run()
    expect(r.logs).toEqual(['registrar: try 1 failed (TypeError)'])
  })

  it('stops at an expired session without counting a try', async () => {
    const r = rig(async () => {
      throw new SessionExpired()
    })
    r.store.queueTester('a@example.com', 0)
    r.store.queueTester('b@example.com', 1)
    expect(await r.run()).toEqual({ added: 0, failed: 0, retried: 0, expired: true })
    expect(r.store.tester('a@example.com')).toMatchObject({ status: 'pending', attempts: 0 })
    expect(r.notices).toEqual([])
  })
})

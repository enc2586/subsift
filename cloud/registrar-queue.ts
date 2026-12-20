// What the registrar (cloud/registrar.ts) does with the test-user queue, apart from the browser so
// tests can drive it: take the oldest pending requests, add each in Google Cloud, record the
// result, and tell the operator. Notices and logs never carry an email.
import type { Notify } from './discord.ts'
import type { Store } from './store.ts'

/** Tries per request before it is left to the operator. */
export const MAX_ATTEMPTS = 3
/** Requests handled per browser session. */
export const BATCH = 5

/** Google Cloud sent the browser to Google's sign-in page: the saved session is gone. */
export class SessionExpired extends Error {
  constructor() {
    super('session expired')
    this.name = 'SessionExpired'
  }
}

/** A step of the Console flow that did not go as expected. The message names the step only. */
export class StepError extends Error {
  constructor(step: string) {
    super(step)
    this.name = 'StepError'
  }
}

/** Adds one email as a test user; resolves once Google Cloud lists it, throws otherwise. */
export type Register = (email: string) => Promise<void>

export interface QueueResult {
  added: number
  failed: number
  /** Tried and left in the queue for the next round. */
  retried: number
  expired: boolean
}

export interface QueueDeps {
  store: Store
  register: Register
  notify: Notify
  log: (line: string) => void
  now?: () => number
}

/** Why a try failed, safe to log: our own step names, otherwise the error's name only. */
const reason = (e: unknown) =>
  e instanceof StepError ? `step ${e.message}` : e instanceof Error ? e.name : 'error'

export async function processQueue(deps: QueueDeps): Promise<QueueResult> {
  const { store, notify, log } = deps
  const now = deps.now ?? Date.now
  const out: QueueResult = { added: 0, failed: 0, retried: 0, expired: false }
  for (const row of store.testers('pending', BATCH)) {
    const attempts = row.attempts + 1
    try {
      await deps.register(row.email)
      store.setTester(row.email, 'added', now(), attempts)
      out.added++
    } catch (e) {
      if (e instanceof SessionExpired) {
        out.expired = true
        break
      }
      const failed = attempts >= MAX_ATTEMPTS
      store.setTester(row.email, failed ? 'failed' : 'pending', now(), attempts)
      log(`registrar: try ${attempts} failed (${reason(e)})`)
      if (failed) out.failed++
      else out.retried++
    }
  }
  const left = store.testerCounts().pending
  if (out.added) log(`registrar: added ${out.added}, ${left} pending`)
  if (out.added) notify(`테스트 사용자 ${out.added}명을 등록했어요 (남은 대기 ${left}건)`)
  if (out.failed) {
    notify(
      `테스트 사용자 ${out.failed}명을 등록하지 못했어요. 서버에서 \`node cloud/registrar.ts list\`로 ` +
        '확인하고 Google Cloud에서 직접 추가해 주세요',
    )
  }
  return out
}

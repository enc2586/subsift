/**
 * Break-nudge bookkeeping for this tab. Module level so leaving the deck (settings, summary) and
 * coming back keeps counting; mirrored to sessionStorage so a reload (or Chrome discarding a
 * background tab) does not start the count over.
 */
export interface BreakSession {
  /** Decisions made in this tab (undo takes one back). */
  decided: number
  /** Decisions since the last nudge (or since the time window started). */
  sinceNudge: number
  /** Start of the current time window: first deck visit, last nudge, or return from a break. */
  windowStart: number
  /** When the deck was last left or hidden (0 = on screen, or never). */
  leftAt: number
}

const KEY = 'subsift-break'

const empty = (): BreakSession => ({ decided: 0, sinceNudge: 0, windowStart: 0, leftAt: 0 })

function load(): BreakSession {
  const s = empty()
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      for (const k of Object.keys(s) as (keyof BreakSession)[]) {
        const v = (raw as Record<string, unknown>)[k]
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) s[k] = v
      }
    }
  } catch {
    // No storage (or bad JSON): count from zero.
  }
  return s
}

export const breakSession: BreakSession = load()

export function saveBreakSession(): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(breakSession))
  } catch {
    // Storage full or blocked: the in-memory count still works for this page.
  }
}

/** "데이터 모두 삭제": nothing of ours stays on the device. */
export function clearBreakSession(): void {
  Object.assign(breakSession, empty())
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Storage blocked: nothing was stored.
  }
}

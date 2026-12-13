import { describe, expect, it } from 'vitest'
import {
  EMPTY_PROGRESS,
  LAST_STEP,
  ONBOARDING_KEY,
  WAIT_STEP,
  WAIT_TTL_MS,
  clampStep,
  guideSteps,
  clearProgress,
  isWaiting,
  loadProgress,
  parseProgress,
  saveProgress,
  serializeProgress,
  settlePage,
  since,
  visitStep,
  homeScreenTip,
} from '../src/lib/onboarding'
import type { ProgressStore } from '../src/lib/onboarding'

function fakeStore(
  init: Record<string, string> = {},
): ProgressStore & { map: Map<string, string> } {
  const map = new Map(Object.entries(init))
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  }
}

describe('parseProgress', () => {
  it('returns empty progress for missing or corrupt input', () => {
    for (const raw of [null, undefined, '', 'not json', '42', 'null', '"x"', '[]']) {
      expect(parseProgress(raw)).toEqual(EMPTY_PROGRESS)
    }
  })

  it('round-trips through serializeProgress', () => {
    const p = { step: 3, exportRequestedAt: 1_700_000_000_000 }
    expect(parseProgress(serializeProgress(p))).toEqual(p)
  })

  it('clamps the step and drops invalid timestamps', () => {
    expect(parseProgress('{"step":99,"exportRequestedAt":-5}')).toEqual({
      step: LAST_STEP,
      exportRequestedAt: null,
    })
    expect(parseProgress('{"step":-2,"exportRequestedAt":"soon"}')).toEqual(EMPTY_PROGRESS)
    expect(parseProgress('{"step":1.6}').step).toBe(2)
  })
})

describe('clampStep', () => {
  it('keeps steps within the guide', () => {
    expect(clampStep(NaN)).toBe(0)
    expect(clampStep(-1)).toBe(0)
    expect(clampStep(2)).toBe(2)
    expect(clampStep(Infinity)).toBe(0)
    expect(clampStep(100)).toBe(LAST_STEP)
  })
})

describe('visitStep and isWaiting', () => {
  const now = 1_700_000_000_000

  it('remembers when the wait step was first reached', () => {
    let p = visitStep(EMPTY_PROGRESS, 1, now)
    expect(p).toEqual({ step: 1, exportRequestedAt: null })
    expect(isWaiting(p, now)).toBe(false)
    p = visitStep(p, WAIT_STEP, now)
    expect(p.exportRequestedAt).toBe(now)
    // Going back and forth keeps the first time.
    p = visitStep(visitStep(p, 0, now + 1000), WAIT_STEP, now + 5000)
    expect(p.exportRequestedAt).toBe(now)
    expect(isWaiting(p, now + 60_000)).toBe(true)
  })

  it('stops waiting after the TTL or for a time in the future', () => {
    const p = { step: WAIT_STEP, exportRequestedAt: now }
    expect(isWaiting(p, now + WAIT_TTL_MS - 1)).toBe(true)
    expect(isWaiting(p, now + WAIT_TTL_MS)).toBe(false)
    expect(isWaiting(p, now - 1)).toBe(false)
  })
})

describe('since', () => {
  const now = 1_700_000_000_000
  it('says how long ago, coarsely', () => {
    expect(since(now - 20_000, now)).toBe('방금')
    expect(since(now - 12 * 60_000, now)).toBe('12분 전')
    expect(since(now - 3 * 3_600_000, now)).toBe('3시간 전')
    expect(since(now - 50 * 3_600_000, now)).toBe('2일 전')
  })
})

describe('storage helpers', () => {
  it('save, load and clear', () => {
    const s = fakeStore()
    expect(loadProgress(s)).toEqual(EMPTY_PROGRESS)
    saveProgress({ step: 2, exportRequestedAt: null }, s)
    expect(s.map.get(ONBOARDING_KEY)).toBe('{"step":2,"exportRequestedAt":null}')
    expect(loadProgress(s)).toEqual({ step: 2, exportRequestedAt: null })
    clearProgress(s)
    expect(s.map.has(ONBOARDING_KEY)).toBe(false)
  })

  it('survives missing or throwing storage', () => {
    const broken: ProgressStore = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(loadProgress(broken)).toEqual(EMPTY_PROGRESS)
    expect(() => saveProgress(EMPTY_PROGRESS, broken)).not.toThrow()
    expect(() => clearProgress(broken)).not.toThrow()
    expect(loadProgress(null)).toEqual(EMPTY_PROGRESS)
  })
})

describe('settlePage', () => {
  const W = 400
  it('stays for a short, slow drag and turns past halfway', () => {
    expect(settlePage(1, -100, 0, W, 5)).toBe(1)
    expect(settlePage(1, -220, 0, W, 5)).toBe(2)
    expect(settlePage(1, 220, 0, W, 5)).toBe(0)
  })

  it('a flick turns a page even when short; a drag that turns back does not', () => {
    expect(settlePage(1, -40, -1500, W, 5)).toBe(2)
    expect(settlePage(1, 40, 1500, W, 5)).toBe(0)
    expect(settlePage(1, -250, 1500, W, 5)).toBe(1)
  })

  it('moves at most one page and stays within bounds', () => {
    expect(settlePage(1, -900, -8000, W, 5)).toBe(2)
    expect(settlePage(0, 300, 2000, W, 5)).toBe(0)
    expect(settlePage(4, -300, -2000, W, 5)).toBe(4)
    expect(settlePage(2, -300, 0, 0, 5)).toBe(2)
  })
})

describe('homeScreenTip', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
  const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1'
  const ANDROID = 'Mozilla/5.0 (Linux; Android 15; SM-X920) AppleWebKit/537.36 Chrome/131.0'
  it('names the right menu per platform', () => {
    expect(homeScreenTip(IPHONE, 5, false)).toContain('Safari 공유 버튼')
    expect(homeScreenTip(IPAD, 5, false)).toContain('Safari 공유 버튼')
    expect(homeScreenTip(ANDROID, 5, false)).toContain('Chrome 메뉴')
  })
  it('says nothing on desktop or once installed', () => {
    expect(homeScreenTip(IPAD, 0, false)).toBe('')
    expect(homeScreenTip(ANDROID, 5, true)).toBe('')
  })
})

describe('guideSteps', () => {
  it('skips the JSON step for Korean and English browsers (and when unknown)', () => {
    const short = ['open', 'choose', 'create', 'email']
    expect(guideSteps(['ko-KR', 'ja'])).toEqual(short)
    expect(guideSteps(['en-GB'])).toEqual(short)
    expect(guideSteps(['EN'])).toEqual(short)
    expect(guideSteps([])).toEqual(short)
    expect(guideSteps(undefined)).toEqual(short)
  })

  it('keeps it when the first language is anything else', () => {
    expect(guideSteps(['ja-JP', 'en-US'])).toContain('format')
    expect(guideSteps(['de'])).toHaveLength(5)
    expect(guideSteps(['kok'])).toContain('format')
  })

  it('remembers the export at the wait step of the shown steps', () => {
    const steps = guideSteps(['ko'])
    const now = 1_000_000
    expect(visitStep(EMPTY_PROGRESS, 2, now, steps).exportRequestedAt).toBeNull()
    expect(visitStep(EMPTY_PROGRESS, 3, now, steps)).toEqual({ step: 3, exportRequestedAt: now })
    expect(visitStep(EMPTY_PROGRESS, 9, now, steps).step).toBe(3)
  })
})

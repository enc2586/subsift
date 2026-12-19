import { describe, expect, it } from 'vitest'
import {
  CONSENT_KEY,
  CONSENT_VERSION,
  clearConsent,
  gateScreen,
  loadConsent,
  needsConsent,
  parseConsent,
  saveConsent,
} from '../src/lib/consent'

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  map: Map<string, string>
} {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  }
}

describe('needsConsent', () => {
  it.each([
    ['nothing stored', null, true],
    ['the same version', { version: CONSENT_VERSION, at: 1 }, false],
    ['an older version', { version: CONSENT_VERSION - 1, at: 1 }, true],
    ['a newer version (rolled back build)', { version: CONSENT_VERSION + 1, at: 1 }, false],
  ])('%s', (_name, stored, expected) => {
    expect(needsConsent(stored, CONSENT_VERSION)).toBe(expected)
  })

  it('asks again when the version goes up', () => {
    const agreed = { version: CONSENT_VERSION, at: 1 }
    expect(needsConsent(agreed, CONSENT_VERSION + 1)).toBe(true)
  })
})

describe('parseConsent', () => {
  it.each([
    [null],
    [''],
    ['not json'],
    ['null'],
    ['{"version":"1","at":1}'],
    ['{"version":0,"at":1}'],
    ['{"version":1.5,"at":1}'],
    ['{"version":1}'],
  ])('rejects %j', (raw) => {
    expect(parseConsent(raw)).toBeNull()
  })

  it('reads what saveConsent wrote', () => {
    const s = memory()
    const c = saveConsent(1234, 3, s)
    expect(c).toEqual({ version: 3, at: 1234 })
    expect(JSON.parse(s.map.get(CONSENT_KEY)!)).toEqual({ version: 3, at: 1234 })
    expect(loadConsent(s)).toEqual({ version: 3, at: 1234 })
  })
})

describe('storage', () => {
  it('clears the stored agreement', () => {
    const s = memory()
    saveConsent(1, CONSENT_VERSION, s)
    clearConsent(s)
    expect(loadConsent(s)).toBeNull()
  })

  it('survives blocked storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(loadConsent(broken)).toBeNull()
    expect(saveConsent(5, CONSENT_VERSION, broken)).toEqual({ version: CONSENT_VERSION, at: 5 })
    expect(() => clearConsent(broken)).not.toThrow()
  })
})

describe('gateScreen', () => {
  it('sends feature screens to the welcome until agreed', () => {
    for (const s of ['upload', 'guide', 'summary', 'deck', 'result', 'settings']) {
      expect(gateScreen(s, false)).toBe('welcome')
      expect(gateScreen(s, true)).toBe(s)
    }
  })

  it('keeps the welcome and the privacy notes open', () => {
    expect(gateScreen('welcome', false)).toBe('welcome')
    expect(gateScreen('privacy', false)).toBe('privacy')
  })
})

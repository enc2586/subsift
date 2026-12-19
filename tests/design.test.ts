import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDesign, DESIGN_KEY, getDesign, isDesign, setDesign } from '../src/lib/design'

describe('design choice', () => {
  let store: Map<string, string>
  let reload: ReturnType<typeof vi.fn>

  beforeEach(() => {
    store = new Map()
    reload = vi.fn()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('location', { reload })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to classic, ignoring unknown values', () => {
    expect(getDesign()).toBe('classic')
    store.set(DESIGN_KEY, 'neon')
    expect(getDesign()).toBe('classic')
    expect(isDesign('classic')).toBe(true)
    expect(isDesign('neon')).toBe(false)
  })

  it('saves a change and reloads; the default is not stored', () => {
    setDesign('arcade')
    expect(store.get(DESIGN_KEY)).toBe('arcade')
    expect(getDesign()).toBe('arcade')
    expect(reload).toHaveBeenCalledTimes(1)

    setDesign('classic')
    expect(store.has(DESIGN_KEY)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('does nothing when the choice is the current one', () => {
    setDesign('classic')
    expect(reload).not.toHaveBeenCalled()
  })

  it('clearDesign forgets the choice', () => {
    store.set(DESIGN_KEY, 'arcade')
    clearDesign()
    expect(getDesign()).toBe('classic')
    expect(reload).not.toHaveBeenCalled()
  })

  it('works when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    expect(getDesign()).toBe('classic')
    setDesign('arcade')
    expect(reload).not.toHaveBeenCalled()
    expect(() => clearDesign()).not.toThrow()
  })
})

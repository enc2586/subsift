import { describe, expect, it } from 'vitest'
import { actionFor, ownsEntry } from '../src/lib/tab-sync'

describe('actionFor', () => {
  const from = 'other'
  it('maps each message from another tab to what this tab does', () => {
    expect(actionFor({ type: 'decisions-changed', from }, 'me')).toBe('reload-deck')
    expect(actionFor({ type: 'unsubscribed', from }, 'me')).toBe('reload-deck')
    expect(actionFor({ type: 'imported', from }, 'me')).toBe('reload-import')
    expect(actionFor({ type: 'cleared', from }, 'me')).toBe('cleared')
  })

  it("ignores this tab's own messages", () => {
    expect(actionFor({ type: 'cleared', from: 'me' }, 'me')).toBeNull()
  })

  it('ignores anything that is not one of our messages', () => {
    for (const data of [
      null,
      undefined,
      'cleared',
      42,
      {},
      { type: 'cleared' },
      { type: 'cleared', from: 1 },
      { type: 'toString', from },
      { type: 'reload', from },
    ]) {
      expect(actionFor(data, 'me')).toBeNull()
    }
  })
})

describe('ownsEntry', () => {
  const live = new Set(['me', 'other'])
  it('lets a tab undo its own entries and entries written before tabs were recorded', () => {
    expect(ownsEntry('me', 'me', live)).toBe(true)
    expect(ownsEntry(undefined, 'me', live)).toBe(true)
  })

  it("leaves another open tab's entries to that tab", () => {
    expect(ownsEntry('other', 'me', live)).toBe(false)
  })

  it('adopts entries of a tab that is gone (closed, or reloaded)', () => {
    expect(ownsEntry('closed', 'me', live)).toBe(true)
  })

  it('without a way to tell which tabs are open, any tab may undo any entry', () => {
    expect(ownsEntry('other', 'me', null)).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { buildRollCells, createRoller } from '../src/lib/roll'
import type { RollCell } from '../src/lib/roll'

function harness(initial: number) {
  let cells: RollCell[] = buildRollCells(String(initial))
  let text = String(initial)
  const frames: Array<() => void> = []
  const roller = createRoller({
    initial,
    format: String,
    reduced: () => false,
    getCells: () => cells,
    setCells: (next) => (cells = next),
    setText: (next) => (text = next),
    waitTick: () => Promise.resolve(),
    waitFrame: () => new Promise<void>((resolve) => frames.push(resolve)),
  })
  const displayed = () => cells.map((c) => (c.digit ? String(c.idx % 10) : c.ch)).join('')
  const flushFrames = async () => {
    while (frames.length) {
      frames.shift()!()
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  return {
    roller,
    frames,
    displayed,
    flushFrames,
    get text() {
      return text
    },
    get cells() {
      return cells
    },
  }
}

describe('createRoller', () => {
  it('cancels an earlier roll when a newer roll overtakes it during a shape change', async () => {
    const h = harness(9)
    const first = h.roller.roll(10, false)
    await Promise.resolve()
    expect(h.frames).toHaveLength(1)

    const second = h.roller.roll(11, false)
    await Promise.resolve()
    expect(h.frames).toHaveLength(2)

    // Resolving the stale frame first must not overwrite the newer target.
    h.frames.shift()!()
    await first
    expect(h.roller.shown).toBe(9)

    await h.flushFrames()
    await second
    expect(h.roller.shown).toBe(11)
    expect(h.displayed()).toBe('11')
    expect(h.text).toBe('11')
  })

  it('does not let a wrapped earlier roll overwrite a later roll that finished synchronously', async () => {
    const h = harness(12)
    // Put cells in the middle band (idx >= 10), as after an earlier upward roll.
    for (const c of h.cells) if (c.digit) c.idx += 10

    // 12 -> 13 wraps [11, 12] -> [1, 2] and pauses for a frame.
    const first = h.roller.roll(13, false)
    await Promise.resolve()
    expect(h.frames).toHaveLength(1)

    // 13 -> 14 sees cells already in [0..9], so it finishes immediately without pausing.
    await h.roller.roll(14, false)
    expect(h.displayed()).toBe('14')
    expect(h.roller.shown).toBe(14)

    // Now the stale 12 -> 13 frame fires: it must not clobber 14 back to 13.
    await h.flushFrames()
    await first
    expect(h.displayed()).toBe('14')
    expect(h.roller.shown).toBe(14)
    expect(h.text).toBe('14')
  })

  it('rebuilds cells when an aborted shape change left a mismatched digit count', async () => {
    const h = harness(10)
    // 10 -> 9 shrinks cells to 1 digit and pauses before updating shown.
    const first = h.roller.roll(9, false)
    await Promise.resolve()
    expect(h.cells).toHaveLength(1)

    // Immediately rolling back to 10 must notice cells has 1 digit, not 2.
    const second = h.roller.roll(10, false)
    await h.flushFrames()
    await Promise.all([first, second])
    expect(h.cells).toHaveLength(2)
    expect(h.displayed()).toBe('10')
    expect(h.roller.shown).toBe(10)
  })

  it('aborts in-flight rolls on cancel()', async () => {
    const h = harness(9)
    const pending = h.roller.roll(10, false)
    await Promise.resolve()
    h.roller.cancel()
    await h.flushFrames()
    await pending
    expect(h.roller.shown).toBe(9)
  })
})

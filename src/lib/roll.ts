/**
 * Pure state/sequencing logic for `Roll.svelte`. Each call to `roll` gets a monotonic sequence
 * token so fast consecutive updates cancel any in-flight animation frame instead of letting an
 * older roll overwrite the newer number.
 */
export const ROLL_REPEAT = 3

export interface RollCell {
  ch: string
  digit: boolean
  idx: number
  animate: boolean
}

export const rollShape = (t: string): string => t.replace(/[0-9]/g, '0')

export function buildRollCells(text: string): RollCell[] {
  return [...text].map((ch) => ({
    ch,
    digit: ch >= '0' && ch <= '9',
    idx: ch >= '0' && ch <= '9' ? Number(ch) : 0,
    animate: false,
  }))
}

export interface RollerDeps {
  initial: number
  format: (n: number) => string
  reduced: () => boolean
  getCells: () => RollCell[]
  setCells: (cells: RollCell[]) => void
  setText: (text: string) => void
  onReducedChange?: () => void
  waitTick: () => Promise<void>
  waitFrame: () => Promise<void>
}

export function createRoller(d: RollerDeps) {
  let shown = d.initial
  let seq = 0

  const cellsShape = () =>
    d
      .getCells()
      .map((c) => (c.digit ? '0' : c.ch))
      .join('')

  async function pause(token: number): Promise<boolean> {
    await d.waitTick()
    if (token !== seq) return false
    await d.waitFrame()
    return token === seq
  }

  async function roll(next: number, counting: boolean): Promise<void> {
    const token = ++seq
    const label = d.format(next)
    d.setText(label)
    if (d.reduced()) {
      const changed = next !== shown
      shown = next
      d.setCells(buildRollCells(label))
      if (changed) d.onReducedChange?.()
      return
    }
    const up = next >= shown
    const startText = d.format(shown)
    const targetShape = rollShape(label)
    if (counting || rollShape(startText) !== targetShape || cellsShape() !== targetShape) {
      d.setCells(buildRollCells(startText.length === label.length ? startText : targetShape))
      if (!(await pause(token))) return
    }
    shown = next
    const targets = [...label].filter((ch) => ch >= '0' && ch <= '9').map(Number)
    const digits = d.getCells().filter((c) => c.digit)
    // Normalise the start position first (no animation) so there is room to roll the right way.
    let wrapped = false
    digits.forEach((c) => {
      if (up && c.idx >= 10) {
        c.idx %= 10
        c.animate = false
        wrapped = true
      } else if (!up && c.idx < 10) {
        c.idx += 10 * (ROLL_REPEAT - 1)
        c.animate = false
        wrapped = true
      }
    })
    if (wrapped && !(await pause(token))) return
    digits.forEach((c, i) => {
      const digit = targets[i]
      if (digit === undefined) return
      // The leftmost digit moves least; each place to the right spins one more turn (at most two).
      const extra = counting ? Math.min(2, i) : 0
      let to = up
        ? c.idx + ((digit - c.idx + 10) % 10) + extra * 10
        : c.idx - ((c.idx - digit + 10) % 10)
      to = Math.max(0, Math.min(ROLL_REPEAT * 10 - 1, to))
      if (to !== c.idx) {
        c.idx = to
        c.animate = true
      }
    })
  }

  return {
    roll,
    cancel() {
      seq++
    },
    get shown() {
      return shown
    },
  }
}

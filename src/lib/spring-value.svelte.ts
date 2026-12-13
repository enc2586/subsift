import { advance, MOVE } from './spring'
import type { SpringParams, SpringState } from './spring'

/**
 * A reactive number that follows its target on a spring (src/lib/spring.ts), for values that
 * change because of a choice rather than a finger: a bar's share, a counter, a sliding thumb.
 * Changing the target mid-flight keeps the current position and velocity (no jump). With
 * `instant` (reduced motion) it jumps straight to the target.
 */
export class SpringValue {
  current = $state(0)
  #s: SpringState
  #params: SpringParams
  #raf = 0
  #last = 0

  constructor(initial: number, params: SpringParams = MOVE) {
    this.current = initial
    this.#s = { position: initial, velocity: 0, target: initial }
    this.#params = params
  }

  get target(): number {
    return this.#s.target
  }

  set(target: number, instant = false): void {
    if (instant || typeof requestAnimationFrame !== 'function') {
      this.stop()
      this.#s = { position: target, velocity: 0, target }
      this.current = target
      return
    }
    if (target === this.#s.target && this.#raf === 0) return
    this.#s = { ...this.#s, target }
    if (this.#raf === 0) {
      this.#last = performance.now()
      this.#raf = requestAnimationFrame(this.#frame)
    }
  }

  stop(): void {
    if (this.#raf !== 0) cancelAnimationFrame(this.#raf)
    this.#raf = 0
  }

  #frame = (now: number) => {
    const dt = (now - this.#last) / 1000
    this.#last = now
    const { state, done } = advance(this.#s, this.#params, dt)
    this.#s = state
    this.current = state.position
    this.#raf = done ? 0 : requestAnimationFrame(this.#frame)
  }
}

import { describe, expect, it } from 'vitest'
import {
  advance,
  isSettled,
  MOMENTUM,
  MOVE,
  project,
  releaseVelocity,
  rubberband,
  stepSpring,
} from '../src/lib/spring'
import type { SpringParams, SpringState } from '../src/lib/spring'

const DT = 1 / 120

/** Runs a spring to rest (or `maxT` seconds) and returns every position. */
function run(s: SpringState, p: SpringParams, maxT = 3): number[] {
  const out: number[] = []
  let cur = s
  for (let t = 0; t < maxT; t += DT) {
    const r = advance(cur, p, DT)
    cur = r.state
    out.push(cur.position)
    if (r.done) break
  }
  return out
}

describe('stepSpring', () => {
  it('critically damped never overshoots, from rest or with velocity toward the target', () => {
    for (const v of [0, 500, 2000]) {
      const xs = run({ position: 0, velocity: v, target: 300 }, MOVE)
      expect(Math.max(...xs)).toBeLessThanOrEqual(300 + 1e-9)
      expect(xs.at(-1)).toBe(300)
    }
  })

  it('under-damped overshoots the target', () => {
    const xs = run({ position: 0, velocity: 0, target: 300 }, MOMENTUM)
    expect(Math.max(...xs)).toBeGreaterThan(301)
    expect(xs.at(-1)).toBe(300)
  })

  it('over-damped approaches without overshoot', () => {
    const xs = run({ position: 0, velocity: 0, target: 100 }, { dampingRatio: 1.6, response: 0.4 })
    expect(Math.max(...xs)).toBeLessThanOrEqual(100)
    expect(xs.at(-1)).toBe(100)
  })

  it('velocity handoff changes the trajectory', () => {
    const still = stepSpring({ position: 0, velocity: 0, target: 0 }, MOVE, 0.05)
    expect(still.position).toBe(0)
    // Thrown away from the target: keeps going that way for a moment before returning.
    const thrown = stepSpring({ position: 0, velocity: 1000, target: 0 }, MOVE, 0.05)
    expect(thrown.position).toBeGreaterThan(10)
    const fwd = stepSpring({ position: 0, velocity: 2000, target: 300 }, MOVE, 0.05)
    const rest = stepSpring({ position: 0, velocity: 0, target: 300 }, MOVE, 0.05)
    expect(fwd.position).toBeGreaterThan(rest.position)
  })

  it('is frame-rate independent (closed form)', () => {
    const s: SpringState = { position: 0, velocity: 400, target: 250 }
    const one = stepSpring(s, MOMENTUM, 0.2)
    let many = s
    for (let i = 0; i < 40; i++) many = stepSpring(many, MOMENTUM, 0.005)
    expect(many.position).toBeCloseTo(one.position, 6)
    expect(many.velocity).toBeCloseTo(one.velocity, 4)
  })

  it('a lower response is snappier', () => {
    const slow = stepSpring({ position: 0, velocity: 0, target: 100 }, MOVE, 0.1)
    const fast = stepSpring(
      { position: 0, velocity: 0, target: 100 },
      { ...MOVE, response: 0.2 },
      0.1,
    )
    expect(fast.position).toBeGreaterThan(slow.position)
  })

  it('dt <= 0 leaves the state unchanged', () => {
    const s = { position: 3, velocity: 7, target: 0 }
    expect(stepSpring(s, MOVE, 0)).toEqual(s)
  })
})

describe('settle', () => {
  it('settles within epsilon and snaps exactly to the target', () => {
    expect(isSettled({ position: 100.2, velocity: 2, target: 100 })).toBe(true)
    expect(isSettled({ position: 101, velocity: 0, target: 100 })).toBe(false)
    expect(isSettled({ position: 100, velocity: 50, target: 100 })).toBe(false)
    const xs = run({ position: 0, velocity: 0, target: 80 }, MOVE)
    expect(xs.at(-1)).toBe(80)
    // Response 0.4 critically damped settles well within a second.
    expect(xs.length * DT).toBeLessThan(1)
  })

  it('clamps long frame gaps', () => {
    const r = advance({ position: 0, velocity: 0, target: 100 }, MOVE, 5)
    expect(r.done).toBe(false)
    expect(r.state.position).toBeLessThan(100)
  })
})

describe('project', () => {
  it('matches Apple’s formula', () => {
    expect(project(0)).toBe(0)
    expect(project(1000)).toBeCloseTo(499, 6)
    expect(project(1000, 0.99)).toBeCloseTo(99, 6)
    expect(project(-500, 0.99)).toBeCloseTo(-49.5, 6)
  })
})

describe('rubberband', () => {
  it('resists progressively and never exceeds the dimension', () => {
    const d = 800
    const a = rubberband(50, d)
    const b = rubberband(500, d)
    expect(a).toBeLessThan(50)
    expect(b).toBeLessThan(500)
    expect(b - a).toBeLessThan(450)
    expect(rubberband(1e9, d)).toBeLessThan(d)
    expect(rubberband(-50, d)).toBeCloseTo(-a)
    expect(rubberband(0, d)).toBe(0)
  })
})

describe('releaseVelocity', () => {
  it('averages the last 100 ms', () => {
    const s = [
      { x: 0, y: 0, t: 0 },
      { x: 10, y: 0, t: 50 },
      { x: 20, y: -5, t: 150 },
      { x: 40, y: -10, t: 200 },
    ]
    const v = releaseVelocity(s, 210)
    // t=50 is more than 100 ms before the last sample: only t=150..200 counts.
    expect(v.vx).toBeCloseTo(((40 - 20) / 50) * 1000)
    expect(v.vy).toBeCloseTo(((-10 - -5) / 50) * 1000)
  })

  it('is zero once the pointer stopped', () => {
    const s = [
      { x: 0, y: 0, t: 0 },
      { x: 100, y: 0, t: 16 },
    ]
    expect(releaseVelocity(s, 200)).toEqual({ vx: 0, vy: 0 })
    expect(releaseVelocity([], 0)).toEqual({ vx: 0, vy: 0 })
  })
})

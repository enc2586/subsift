import { describe, expect, it } from 'vitest'
import { SPRINGS } from '../src/lib/spring'
import { kickVelocity, springEasing } from '../src/lib/spring-css'
import { stepSpring } from '../src/lib/spring'

function samples(easing: string): number[] {
  return easing
    .replace(/^linear\(|\)$/g, '')
    .split(',')
    .map(Number)
}

describe('springEasing', () => {
  it('goes from 0 to 1 and ends exactly on 1', () => {
    for (const p of Object.values(SPRINGS)) {
      const v = samples(springEasing(p).easing)
      expect(v[0]).toBe(0)
      expect(v[v.length - 1]).toBe(1)
      expect(v.length).toBeGreaterThanOrEqual(13)
    }
  })

  it('overshoots when under-damped and not when critically damped', () => {
    expect(Math.max(...samples(springEasing(SPRINGS.press).easing))).toBeGreaterThan(1.05)
    expect(Math.max(...samples(springEasing(SPRINGS.sheet).easing))).toBeLessThanOrEqual(1)
  })

  it('settles faster for a smaller response', () => {
    expect(springEasing(SPRINGS.fly).duration).toBeLessThan(springEasing(SPRINGS.count).duration)
  })

  it('caches by parameters', () => {
    expect(springEasing(SPRINGS.pop)).toBe(springEasing({ ...SPRINGS.pop }))
  })
})

describe('kickVelocity', () => {
  it('makes a kicked spring peak where asked', () => {
    for (const name of ['pop', 'hop', 'press'] as const) {
      const p = SPRINGS[name]
      let s = { position: 0, velocity: kickVelocity(p, 14), target: 0 }
      let peak = 0
      for (let t = 0; t < 1; t += 1 / 2000) {
        s = stepSpring(s, p, 1 / 2000)
        peak = Math.max(peak, s.position)
      }
      expect(peak).toBeCloseTo(14, 0)
    }
  })
})

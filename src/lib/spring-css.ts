import { stepSpring } from './spring'
import type { SpringParams, SpringState } from './spring'

/**
 * A spring as a CSS easing, for anything whose end is known up front (a press, a pop, a stamp).
 * The 0→1 response is sampled into `linear(...)`, so CSS transitions and `element.animate()` get
 * a real spring without a requestAnimationFrame loop. Pure: same input, same string.
 */
export interface SpringEasing {
  easing: string
  /** Milliseconds until the spring has settled. */
  duration: number
}

const cache = new Map<string, SpringEasing>()

/**
 * `velocity` is the start speed in progress units per second (1 = the whole distance per second).
 * Settled means within 0.2% of the target and almost still; the result is 12 to 90 samples.
 */
export function springEasing(p: SpringParams, velocity = 0): SpringEasing {
  const key = `${p.dampingRatio}/${p.response}/${velocity}`
  const hit = cache.get(key)
  if (hit) return hit
  const start: SpringState = { position: 0, velocity, target: 1 }
  const dt = 1 / 240
  let s = start
  let settle = 3
  for (let t = dt; t < 3; t += dt) {
    s = stepSpring(s, p, dt)
    if (Math.abs(1 - s.position) < 0.002 && Math.abs(s.velocity) < 0.05) {
      settle = t
      break
    }
  }
  const n = Math.max(12, Math.min(90, Math.round(settle * 60)))
  const points: number[] = []
  for (let i = 0; i <= n; i++) {
    points.push(i === n ? 1 : stepSpring(start, p, (settle * i) / n).position)
  }
  const out = {
    easing: `linear(${points.map((v) => +v.toFixed(4)).join(', ')})`,
    duration: Math.round(settle * 1000),
  }
  cache.set(key, out)
  return out
}

/**
 * The initial velocity that makes a spring started at rest on its target (a "kick") peak at
 * `peak` (in the value's own units). Closed form for an under-damped spring. Use it for pops
 * (scale +0.15 and back) and hops (up 14px and back).
 */
export function kickVelocity(p: SpringParams, peak: number): number {
  const z = p.dampingRatio
  if (z >= 1) return peak
  const w0 = (2 * Math.PI) / p.response
  const wd = w0 * Math.sqrt(1 - z * z)
  const t = Math.atan2(wd, z * w0) / wd
  const gain = (Math.exp(-z * w0 * t) * Math.sin(wd * t)) / wd
  return peak / gain
}

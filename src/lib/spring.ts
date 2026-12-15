/**
 * A tiny spring engine for gesture-driven motion, after Apple's "Designing Fluid Interfaces".
 *
 * Pure and DOM-free: the caller steps it from requestAnimationFrame with the real frame time.
 * Parameters are Apple's designer-friendly pair instead of mass/stiffness/damping:
 *
 * - `dampingRatio`: 1 = critically damped (no overshoot), below 1 overshoots, above 1 creeps.
 * - `response`: seconds for one undamped oscillation; lower is snappier. Not a duration.
 *
 * Steps use the closed-form solution of the damped oscillator, so the result does not depend on
 * the frame rate and a long frame cannot make it unstable.
 */

export interface SpringParams {
  dampingRatio: number
  /** Seconds. */
  response: number
}

export interface SpringState {
  /** Current (presentation) value, e.g. px. */
  position: number
  /** Units per second, e.g. px/s. */
  velocity: number
  target: number
}

/** Moving or repositioning something (Apple ships 1.0 / 0.4). */
export const MOVE: SpringParams = { dampingRatio: 1, response: 0.4 }
/** After a gesture that carried momentum (a flick): a little overshoot. */
export const MOMENTUM: SpringParams = { dampingRatio: 0.8, response: 0.4 }
/** Sheets and drawers. */
export const SHEET: SpringParams = { dampingRatio: 1, response: 0.3 }

/**
 * The motion vocabulary of A안 (docs/DESIGN.md "움직임"). Components pick a preset by name and
 * never write their own damping or response. Under reduced motion `springFor` (lib/motion.ts)
 * swaps the bouncy ones for SHEET.
 */
export const SPRINGS = {
  /** Letting go of a button: the lip comes back and overshoots a little. */
  press: { dampingRatio: 0.5, response: 0.32 },
  /** A stamp, a number chip, a toast arriving. */
  pop: { dampingRatio: 0.45, response: 0.38 },
  /** A deck card finding its place again. */
  back: { dampingRatio: 0.6, response: 0.42 },
  /** A deck card leaving, carrying the release velocity. */
  fly: { dampingRatio: 1, response: 0.32 },
  /** The next card coming up. */
  rise: { dampingRatio: 0.7, response: 0.42 },
  /** The mascot jumping, profiles landing on a tray. */
  hop: { dampingRatio: 0.4, response: 0.45 },
  /** Progress and ratio bars. */
  fill: { dampingRatio: 0.8, response: 0.5 },
  /** Sheets and dialogs. Does not bounce. */
  sheet: { dampingRatio: 1, response: 0.3 },
  /** Numbers counting up. */
  count: { dampingRatio: 0.85, response: 0.6 },
} as const satisfies Record<string, SpringParams>

export type SpringName = keyof typeof SPRINGS

/** Settled when both are within these (px and px/s). */
export const POSITION_EPSILON = 0.5
export const VELOCITY_EPSILON = 5

/**
 * Advances a spring by `dt` seconds and returns the new state (target unchanged). Exact for any
 * dt; dt <= 0 returns the state as is.
 */
export function stepSpring(s: SpringState, p: SpringParams, dt: number): SpringState {
  if (!(dt > 0)) return { ...s }
  const response = Math.max(1e-3, p.response)
  const zeta = Math.max(0, p.dampingRatio)
  const w0 = (2 * Math.PI) / response
  const x0 = s.position - s.target
  const v0 = s.velocity
  let x: number
  let v: number
  if (zeta < 1) {
    // Under-damped: decaying oscillation.
    const a = zeta * w0
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    const b = (v0 + a * x0) / wd
    const e = Math.exp(-a * dt)
    const c = Math.cos(wd * dt)
    const sn = Math.sin(wd * dt)
    x = e * (x0 * c + b * sn)
    v = e * (v0 * c - (a * b + x0 * wd) * sn)
  } else if (zeta === 1) {
    // Critically damped: fastest approach without overshoot.
    const b = v0 + w0 * x0
    const e = Math.exp(-w0 * dt)
    x = e * (x0 + b * dt)
    v = e * (v0 - w0 * b * dt)
  } else {
    // Over-damped: two decaying exponentials.
    const r = Math.sqrt(zeta * zeta - 1)
    const r1 = -w0 * (zeta - r)
    const r2 = -w0 * (zeta + r)
    const c2 = (v0 - r1 * x0) / (r2 - r1)
    const c1 = x0 - c2
    const e1 = Math.exp(r1 * dt)
    const e2 = Math.exp(r2 * dt)
    x = c1 * e1 + c2 * e2
    v = c1 * r1 * e1 + c2 * r2 * e2
  }
  return { position: s.target + x, velocity: v, target: s.target }
}

/** True when the spring is at rest on its target (within the epsilons). */
export function isSettled(
  s: SpringState,
  posEps = POSITION_EPSILON,
  velEps = VELOCITY_EPSILON,
): boolean {
  return Math.abs(s.position - s.target) < posEps && Math.abs(s.velocity) < velEps
}

/**
 * Steps and snaps to the target once settled. Returns the new state and whether it is done.
 * Frame gaps longer than `maxDt` (a backgrounded tab) are clamped so motion resumes smoothly.
 */
export function advance(
  s: SpringState,
  p: SpringParams,
  dt: number,
  maxDt = 1 / 15,
): { state: SpringState; done: boolean } {
  const next = stepSpring(s, p, Math.min(dt, maxDt))
  if (isSettled(next))
    return { state: { position: s.target, velocity: 0, target: s.target }, done: true }
  return { state: next, done: false }
}

/**
 * Apple's momentum projection: where something moving at `velocity` (units/s) comes to rest
 * under scroll-like deceleration. 0.998 is UIScrollView's normal rate; 0.99 is "fast".
 */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate)
}

/**
 * Rubber-band resistance past a boundary: `overshoot` px of finger travel moves the content
 * less and less, approaching but never reaching `dimension`.
 */
export function rubberband(overshoot: number, dimension: number, c = 0.55): number {
  if (dimension <= 0) return 0
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot))
}

/** A position/time sample for release velocity. */
export interface Sample {
  x: number
  y: number
  /** Milliseconds (event timeStamp). */
  t: number
}

/**
 * Release velocity (units/s) from recent pointer samples: the average over the last `window` ms.
 * Zero when the pointer has been still for `stale` ms before `now` (the finger stopped).
 */
export function releaseVelocity(
  samples: readonly Sample[],
  now: number,
  window = 100,
  stale = 80,
): { vx: number; vy: number } {
  const last = samples[samples.length - 1]
  if (!last || now - last.t > stale) return { vx: 0, vy: 0 }
  let first = last
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > window) break
    first = samples[i]
  }
  const dt = last.t - first.t
  if (dt <= 0) return { vx: 0, vy: 0 }
  return { vx: ((last.x - first.x) / dt) * 1000, vy: ((last.y - first.y) / dt) * 1000 }
}

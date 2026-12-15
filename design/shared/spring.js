/**
 * Spring helpers for the design boards. Same closed-form damped oscillator as src/lib/spring.ts
 * (Apple's dampingRatio/response pair), so whatever feels right here maps 1:1 onto the app.
 *
 * - Spring: an rAF-driven value for gestures and chained motion. Retargeting keeps velocity.
 * - springEasing(): samples a 0→1 spring into a CSS linear() easing, for CSS transitions and
 *   element.animate(). Use it for anything predetermined (presses, pops, stamps).
 */

/** Advances a spring by dt seconds. Exact for any dt (closed form). */
export function stepSpring(s, p, dt) {
  if (!(dt > 0)) return { ...s }
  const response = Math.max(1e-3, p.response)
  const zeta = Math.max(0, p.dampingRatio)
  const w0 = (2 * Math.PI) / response
  const x0 = s.position - s.target
  const v0 = s.velocity
  let x
  let v
  if (zeta < 1) {
    const a = zeta * w0
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    const b = (v0 + a * x0) / wd
    const e = Math.exp(-a * dt)
    const c = Math.cos(wd * dt)
    const sn = Math.sin(wd * dt)
    x = e * (x0 * c + b * sn)
    v = e * (v0 * c - (a * b + x0 * wd) * sn)
  } else if (zeta === 1) {
    const b = v0 + w0 * x0
    const e = Math.exp(-w0 * dt)
    x = e * (x0 + b * dt)
    v = e * (v0 - w0 * b * dt)
  } else {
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

/** Apple's momentum projection: where a flick at `velocity` (units/s) comes to rest. */
export function project(velocity, rate = 0.998) {
  return ((velocity / 1000) * rate) / (1 - rate)
}

/** Rubber-band resistance past a boundary. */
export function rubberband(overshoot, dimension, c = 0.55) {
  if (dimension <= 0) return 0
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot))
}

/** Release velocity (units/s) from {x, y, t(ms)} samples, averaged over the last `window` ms. */
export function releaseVelocity(samples, now, window = 100, stale = 80) {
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

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const easingCache = new Map()

/**
 * A spring as a CSS easing: { easing: 'linear(...)', duration: ms }. `velocity` is the initial
 * velocity in progress units per second (1 = the whole distance per second).
 *
 *   const s = springEasing({ dampingRatio: 0.5, response: 0.32 })
 *   el.animate([{ transform: 'scale(.9)' }, { transform: 'none' }], s)
 *   el.style.transition = `transform ${s.duration}ms ${s.easing}`
 */
export function springEasing(p, { velocity = 0 } = {}) {
  const key = `${p.dampingRatio}/${p.response}/${velocity}`
  const hit = easingCache.get(key)
  if (hit) return hit
  const s0 = { position: 0, velocity, target: 1 }
  const dt = 1 / 240
  let s = s0
  let settle = 3
  for (let t = dt; t < 3; t += dt) {
    s = stepSpring(s, p, dt)
    if (Math.abs(1 - s.position) < 0.002 && Math.abs(s.velocity) < 0.05) {
      settle = t
      break
    }
  }
  const n = Math.max(12, Math.min(90, Math.round(settle * 60)))
  const pts = []
  for (let i = 0; i <= n; i++) pts.push(i === n ? 1 : stepSpring(s0, p, (settle * i) / n).position)
  const out = {
    easing: `linear(${pts.map((v) => +v.toFixed(4)).join(', ')})`,
    duration: Math.round(settle * 1000),
  }
  easingCache.set(key, out)
  return out
}

/**
 * An animated number. `eps` is the settle precision in the value's own units (0.5 for px,
 * 0.001 for a scale).
 *
 *   const x = new Spring(0, { dampingRatio: 0.6, response: 0.4 })
 *   x.onChange((v) => (el.style.transform = `translateX(${v}px)`))
 *   await x.to(120, { velocity: 900 })
 */
export class Spring {
  constructor(value = 0, params = { dampingRatio: 1, response: 0.4 }, eps = 0.5) {
    this.s = { position: value, velocity: 0, target: value }
    this.p = params
    this.eps = eps
    this.raf = 0
    this.last = 0
    this.subs = new Set()
    this.resolve = null
  }
  get value() {
    return this.s.position
  }
  get velocity() {
    return this.s.velocity
  }
  get target() {
    return this.s.target
  }
  onChange(fn) {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }
  emit() {
    for (const fn of this.subs) fn(this.s.position, this.s.velocity)
  }
  /** Jump without animating (drag follows the finger this way). */
  set(v) {
    this.stop()
    this.s = { position: v, velocity: 0, target: v }
    this.emit()
  }
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.last = 0
    const r = this.resolve
    this.resolve = null
    r?.()
  }
  to(target, { params, velocity } = {}) {
    if (params) this.p = params
    if (velocity !== undefined) this.s.velocity = velocity
    this.s.target = target
    if (reducedMotion()) {
      this.set(target)
      return Promise.resolve()
    }
    const prev = this.resolve
    const done = new Promise((resolve) => {
      this.resolve = () => {
        prev?.()
        resolve()
      }
    })
    if (!this.raf) this.raf = requestAnimationFrame(this.tick)
    return done
  }
  tick = (now) => {
    const dt = this.last ? Math.min((now - this.last) / 1000, 1 / 15) : 1 / 60
    this.last = now
    const next = stepSpring(this.s, this.p, dt)
    const settled =
      Math.abs(next.position - next.target) < this.eps && Math.abs(next.velocity) < this.eps * 10
    this.s = settled ? { position: next.target, velocity: 0, target: next.target } : next
    this.emit()
    if (settled) {
      this.raf = 0
      this.last = 0
      const r = this.resolve
      this.resolve = null
      r?.()
    } else {
      this.raf = requestAnimationFrame(this.tick)
    }
  }
}

/** Plays a predetermined spring on transform/opacity keyframes with WAAPI. */
export function springAnimate(el, keyframes, params, opts = {}) {
  if (reducedMotion()) {
    const last = keyframes[keyframes.length - 1]
    const fade = { opacity: last.opacity ?? 1 }
    return el.animate([{ opacity: keyframes[0].opacity ?? 1 }, fade], {
      duration: 150,
      fill: opts.fill ?? 'none',
    })
  }
  const { easing, duration } = springEasing(params, opts)
  return el.animate(keyframes, {
    easing,
    duration,
    fill: opts.fill ?? 'none',
    delay: opts.delay ?? 0,
  })
}

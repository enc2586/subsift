import { SPRINGS, stepSpring } from './spring'
import type { SpringName, SpringParams, SpringState } from './spring'
import { kickVelocity, springEasing } from './spring-css'
import type { SpringEasing } from './spring-css'

/**
 * Motion helpers on top of the named springs. Browser-only (they read matchMedia and use the
 * Web Animations API); the maths is in spring.ts and spring-css.ts.
 *
 * Reduced motion (docs/DESIGN.md): bouncy springs become `sheet`, moves become a short fade.
 * Dragging is not affected (following the hand is control, not motion).
 */

export const reduced = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A spring by name; `sheet` under reduced motion. `fly` stays (it only travels, never bounces). */
export function springFor(name: SpringName): SpringParams {
  return reduced() && name !== 'fly' ? SPRINGS.sheet : SPRINGS[name]
}

/** CSS easing and duration for a named spring. */
export function ease(name: SpringName, velocity = 0): SpringEasing {
  return springEasing(springFor(name), velocity)
}

/**
 * Plays transform/opacity keyframes on a named spring. Under reduced motion it only fades from
 * the first keyframe's opacity to the last one's, in 150ms.
 */
export function play(
  el: Element,
  keyframes: Keyframe[],
  name: SpringName,
  opts: { velocity?: number; fill?: FillMode; delay?: number } = {},
): Animation {
  if (reduced()) {
    const last = keyframes[keyframes.length - 1]
    return el.animate([{ opacity: keyframes[0].opacity ?? 1 }, { opacity: last.opacity ?? 1 }], {
      duration: 150,
      fill: opts.fill ?? 'none',
      delay: opts.delay ?? 0,
    })
  }
  const { easing, duration } = ease(name, opts.velocity ?? 0)
  return el.animate(keyframes, {
    easing,
    duration,
    fill: opts.fill ?? 'none',
    delay: opts.delay ?? 0,
  })
}

/**
 * Gives a value at rest a kick and lets it spring back: it leaves 0 with enough speed to peak at
 * `peak`, then settles on 0 (a stamp's scale +0.15, a hop's -14px). Calls `onValue` every frame;
 * resolves when settled. Under reduced motion it does nothing.
 */
export function kick(
  name: SpringName,
  peak: number,
  onValue: (v: number) => void,
  epsilon = 0.001,
): Promise<void> {
  if (reduced()) {
    onValue(0)
    return Promise.resolve()
  }
  const p = SPRINGS[name]
  let s: SpringState = { position: 0, velocity: kickVelocity(p, peak), target: 0 }
  return new Promise((resolve) => {
    let last = 0
    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60
      last = now
      // stepSpring, not advance(): advance settles with px-sized epsilons, too coarse for a scale
      s = stepSpring(s, p, Math.min(dt, 1 / 15))
      onValue(s.position)
      if (Math.abs(s.position) < epsilon && Math.abs(s.velocity) < epsilon * 10) {
        onValue(0)
        resolve()
      } else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

/** Writes the press and sheet springs into CSS custom properties (app.css uses them). */
function applyEasings() {
  const root = document.documentElement.style
  const press = ease('press')
  const sheet = ease('sheet')
  root.setProperty('--press-ease', press.easing)
  root.setProperty('--press-dur', `${press.duration}ms`)
  root.setProperty('--sheet-ease', sheet.easing)
  root.setProperty('--sheet-dur', `${sheet.duration}ms`)
}

/** Call once before mounting; follows changes of the reduced-motion setting. */
export function installMotion() {
  applyEasings()
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyEasings)
}

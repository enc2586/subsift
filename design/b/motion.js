/**
 * Motion for B안. Every spring comes from the table in design/b/DESIGN.md; nothing else invents
 * values. Entrances run once per unit (a screen, or a section of a tall screen) when it scrolls
 * into view, and `?static=1` skips them all.
 */
import { Spring, reducedMotion, springAnimate, springEasing } from '../shared/spring.js'

export const SP = {
  squish: { dampingRatio: 0.38, response: 0.36 },
  slap: { dampingRatio: 0.48, response: 0.34 },
  peel: { dampingRatio: 1, response: 0.22 },
  back: { dampingRatio: 0.55, response: 0.45 },
  fly: { dampingRatio: 1, response: 0.36 },
  rise: { dampingRatio: 0.65, response: 0.42 },
  slide: { dampingRatio: 0.75, response: 0.38 },
  sheet: { dampingRatio: 1, response: 0.32 },
  count: { dampingRatio: 0.85, response: 0.6 },
}
export const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
export const STATIC = new URLSearchParams(location.search).get('static') === '1'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export const lerp = (a, b, t) => a + (b - a) * t

/** Bouncy springs fall back to `sheet` (no overshoot) when the user asks for less motion. */
export const calm = (p) => (reducedMotion() ? SP.sheet : p)

/** A sticker slapping onto the page: 1.25 → 1 with `slap`, fading in. `base` is a resting scale. */
export function slapIn(el, delay = 0, base = 1) {
  return springAnimate(
    el,
    [
      { opacity: 0, scale: String(1.25 * base) },
      { opacity: 1, scale: String(base) },
    ],
    SP.slap,
    { delay, fill: 'backwards' },
  )
}

/** Paper only fades. */
export function fadeIn(el, delay = 0, duration = 220) {
  return el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: reducedMotion() ? 150 : duration,
    easing: EASE_OUT,
    delay,
    fill: 'backwards',
  })
}

/** A one-off bounce on something that just changed (tally sticker, number sticker). */
export function pop(el, from = 1.25) {
  return springAnimate(el, [{ scale: String(from) }, { scale: '1' }], SP.slap)
}

const fmt = (v, decimals) =>
  decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString('ko-KR')

/** Rolls a number from `from` to `to` with `count`. A new roll on the same element replaces the old. */
export function countUp(el, to, { from = 0, decimals = 0 } = {}) {
  el._count?.stop()
  const s = new Spring(from, SP.count, decimals ? 0.005 : 0.5)
  s.onChange((v) => (el.textContent = fmt(v, decimals)))
  el._count = s
  el.textContent = fmt(from, decimals)
  s.to(to)
  return s
}
export const showNumber = (el, v, decimals = 0) => {
  el._count?.stop()
  el._count = null
  el.textContent = fmt(v, decimals)
}

/** Spring-driven value for things the user can re-trigger quickly (pills, knobs, bars). */
export function springValue(value, params, eps = 0.001) {
  return new Spring(value, params, eps)
}

/* ---------- press: volume-keeping squish, jelly release ---------- */

const PRESSABLE = '.b-screen button, .parts button, .b-screen [data-press]'
const NO_SQUISH = '.row, .rrow, .seg > button, .toggle, .slot, .deck-card, [data-nosquish]'

export function installPress(root = document) {
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(PRESSABLE)
    if (!el || el.matches(NO_SQUISH) || el.closest('.deck-card') || el.disabled) return
    if (el.getAttribute('aria-disabled') === 'true') return
    const w = el.offsetWidth || 1
    // A full-width button stretching 5% (17px) reads as a glitch, so wide ones stretch ≤ 8px.
    const sx = Math.min(1.05, 1 + 8 / w)
    const press = el.animate([{ scale: `${sx} 0.92` }], {
      duration: 80,
      easing: EASE_OUT,
      fill: 'forwards',
    })
    const release = () => {
      el.removeEventListener('pointerup', release)
      el.removeEventListener('pointercancel', release)
      el.removeEventListener('pointerleave', release)
      const cur = getComputedStyle(el).scale
      const { easing, duration } = springEasing(calm(SP.squish))
      el.animate([{ scale: cur === 'none' ? '1' : cur }, { scale: '1' }], { easing, duration })
      press.cancel()
    }
    el.addEventListener('pointerup', release)
    el.addEventListener('pointercancel', release)
    el.addEventListener('pointerleave', release)
  })
}

/* ---------- entrance units ---------- */

const units = []

/**
 * Registers an entrance unit. `enter()` plays the entrance, `reset()` puts custom state back
 * (counts, moved stickers) before a replay, `prime()` sets the before-entrance state (numbers at
 * 0) for units that wait off screen. Elements with [data-enter] inside get the default treatment:
 * `slap` for stickers (40ms apart), `fade` for paper. While a unit waits it has .b-pending, which
 * hides its entrance targets so nothing blinks from final state to start state.
 */
export function unit(
  el,
  { enter = () => {}, reset = () => {}, prime = () => {}, auto = true } = {},
) {
  const u = { el, enter, reset, prime, auto, played: false }
  units.push(u)
  return u
}

function playDefault(el) {
  let slaps = 0
  let fades = 0
  for (const t of el.querySelectorAll('[data-enter]')) {
    const kind = t.dataset.enter
    if (kind === 'slap') slapIn(t, 60 + 40 * slaps++)
    else fadeIn(t, 30 * fades++)
  }
}

function play(u) {
  u.played = true
  if (u.auto) playDefault(u.el)
  u.enter()
  // The entrance keyframes now hold the start state (fill: backwards), so the cover can go.
  u.el.classList.remove('b-pending')
}

function wait4(u) {
  u.el.classList.add('b-pending')
  u.prime()
  io.observe(u.el)
}

function visible(el) {
  const r = el.getBoundingClientRect()
  if (r.height <= 0) return false
  const top = Math.max(r.top, 0)
  const bottom = Math.min(r.bottom, innerHeight)
  return bottom - top > Math.min(r.height, innerHeight) * 0.25 && r.right > 0 && r.left < innerWidth
}

let io = null

export function startUnits() {
  if (STATIC) return
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        // A quarter of the unit, or a third of the viewport for tall ones, before it plays.
        const enough =
          e.intersectionRatio >= 0.25 || e.intersectionRect.height >= innerHeight * 0.33
        if (!e.isIntersecting || !enough) continue
        const u = units.find((x) => x.el === e.target)
        if (u && !u.played) {
          io.unobserve(u.el)
          play(u)
        }
      }
    },
    { threshold: [0, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5] },
  )
  for (const u of units) {
    // Units already on screen start now, before the first paint, so nothing flashes.
    if (visible(u.el)) play(u)
    else wait4(u)
  }
}

export function replayUnits() {
  if (STATIC) {
    for (const u of units) u.reset()
    return
  }
  for (const u of units) {
    for (const a of u.el.getAnimations({ subtree: true })) a.cancel()
    u.reset()
    u.played = false
    io?.unobserve(u.el)
  }
  for (const u of units) {
    if (visible(u.el)) play(u)
    else wait4(u)
  }
}

export { reducedMotion, springAnimate, springEasing, Spring }

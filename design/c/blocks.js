/**
 * C안 · 통통 블록: the eye block, its physics (drop, arc, squash, blink) and the scoreboard
 * odometer. Every spring comes from the table in design/c/DESIGN.md.
 */
import { Spring, reducedMotion, springAnimate, springEasing } from '../shared/spring.js'

/** DESIGN.md "움직임" table. */
export const SP = {
  press: { dampingRatio: 0.7, response: 0.3 },
  land: { dampingRatio: 0.42, response: 0.3 },
  back: { dampingRatio: 0.75, response: 0.45 },
  fly: { dampingRatio: 1, response: 0.32 },
  rise: { dampingRatio: 0.8, response: 0.45 },
  roll: { dampingRatio: 0.9, response: 0.6 },
  wave: { dampingRatio: 0.6, response: 0.4 },
  sheet: { dampingRatio: 1, response: 0.3 },
}

/** Falling blocks: px/s², straight from DESIGN.md. */
export const GRAVITY = 2600
/** Wave stagger between neighbouring blocks (ms). */
export const WAVE_STEP = 25
/** Strong ease-out for the 80ms press-down (DESIGN.md "버튼 누름"). */
export const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
/** Colour field reveal (DESIGN.md "화면 전환"). */
export const EASE_REVEAL = 'cubic-bezier(0.32, 0.72, 0, 1)'

/** Profile colours (rounded squares, white initial). Thumbnails reuse them. */
export const AVATAR = [
  '#7B8CFF',
  '#FF9F6B',
  '#2EC4B6',
  '#B983FF',
  '#F2A900',
  '#3FB6F2',
  '#FF7EA8',
  '#8E99AB',
]
export const INK_ON_COLOR = '#10151F'

/** Tiny hyperscript: h('div.a.b', { attrs }, ...children). Strings become text nodes. */
export function h(tag, attrs, ...kids) {
  const [name, ...classes] = tag.split('.')
  const el = document.createElement(name || 'div')
  if (classes.length) el.className = classes.join(' ')
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs)
    attrs = null
  }
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue
    if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) el.style.setProperty(p, val)
        else el.style[p] = val
      }
    } else if (k === 'class') el.className += (el.className ? ' ' : '') + v
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else if (k === 'text') el.textContent = v
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  append(el, kids)
  return el
}

function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Eye block                                                                                   */

/**
 * A rounded square (radius 30% of the side) with two dots for eyes: dot = 14% of the side,
 * 28% apart, centred 40% from the top. Light blocks get ink eyes, cobalt gets white.
 */
export function eyeBlock({
  size = 28,
  color = 'var(--mint)',
  eyes = size >= 16,
  white = false,
  cls = '',
} = {}) {
  const el = h(`span.eb${cls ? '.' + cls.split(' ').join('.') : ''}`, {
    'aria-hidden': 'true',
    style: { '--s': `${size}px`, '--c': color, ...(white ? { '--eye': '#FFFFFF' } : {}) },
  })
  if (eyes) el.append(h('span.eb-eyes', h('i'), h('i')))
  return el
}

/** Re-colours a block; cobalt blocks get white eyes. */
export function paintBlock(el, color, white = false) {
  el.style.setProperty('--c', color)
  if (white) el.style.setProperty('--eye', '#FFFFFF')
  else el.style.removeProperty('--eye')
}

/** One blink: eyes squash to scaleY(0.1) and hold for 90ms. */
export function blink(el, delay = 0) {
  const eyes = el.querySelector('.eb-eyes')
  if (!eyes || reducedMotion()) return null
  return eyes.animate(
    [
      { transform: 'scaleY(1)' },
      { transform: 'scaleY(0.1)', offset: 0.2 },
      { transform: 'scaleY(0.1)', offset: 0.8 },
      { transform: 'scaleY(1)' },
    ],
    { duration: 150, delay, easing: 'linear' },
  )
}

/**
 * Landing squash with the `land` spring. Blocks squash to scale(1.15, 0.8); bins and buttons use
 * a smaller amplitude so a 64px button does not lose a fifth of its height.
 */
export function squash(el, { amount = 'block', delay = 0 } = {}) {
  if (reducedMotion()) return null
  const from = amount === 'block' ? 'scale(1.15, 0.8)' : 'scale(1.06, 0.88)'
  el.style.transformOrigin = '50% 100%'
  return springAnimate(el, [{ transform: from }, { transform: 'none' }], SP.land, { delay })
}

/** The colour-change pop of the plan grid and the milestone: 1.15 → 1 with `wave`. */
export function pop(el, { delay = 0, from = 'scale(1.15)' } = {}) {
  if (reducedMotion()) return null
  return springAnimate(el, [{ transform: from }, { transform: 'none' }], SP.wave, {
    delay,
    fill: 'backwards',
  })
}

/* ------------------------------------------------------------------------------------------ */
/* Physics: one shared rAF loop for every falling or flying block                              */

const bodies = new Set()
let raf = 0
function tick(now) {
  for (const b of [...bodies]) if (b(now) === false) bodies.delete(b)
  raf = bodies.size ? requestAnimationFrame(tick) : 0
}
function addBody(step) {
  bodies.add(step)
  if (!raf) raf = requestAnimationFrame(tick)
  return () => bodies.delete(step)
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Drops an element that already sits in its final place: it starts `height` px above, falls
 * with gravity, then squashes (and blinks if asked). Resolves on touchdown.
 */
export function dropIn(el, { height = 220, delay = 0, blinkOnLand = true, onLand } = {}) {
  el.getAnimations().forEach((a) => a.cancel())
  if (reducedMotion()) {
    el.style.transform = ''
    el.style.opacity = '0'
    return wait(delay).then(() => {
      el.style.opacity = ''
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
      onLand?.(el)
    })
  }
  el.style.transform = `translateY(${-height}px)`
  el.style.opacity = '0'
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      let t0 = 0
      addBody((now) => {
        if (!el.isConnected) {
          resolve()
          return false
        }
        if (!t0) t0 = now
        const s = (now - t0) / 1000
        const y = -height + 0.5 * GRAVITY * s * s
        if (y >= 0) {
          el.style.transform = ''
          el.style.opacity = ''
          squash(el)
          if (blinkOnLand) blink(el, 60)
          onLand?.(el)
          resolve()
          return false
        }
        el.style.transform = `translateY(${y}px)`
        el.style.opacity = String(Math.min(1, s / 0.08))
        return true
      })
    }, delay)
    el._dropTimer = t
  })
}

/** Puts a dropped element back to rest at once (for static mode and replays). */
export function settle(el) {
  clearTimeout(el._dropTimer)
  el.getAnimations().forEach((a) => a.cancel())
  el.style.transform = ''
  el.style.opacity = ''
}

/**
 * Throws a block along a parabola from `from` to `to` (layer coordinates, centre points):
 * it first rises `lift` px above the higher point, then falls with gravity. Tilts a little in
 * the air and lands upright. `onLand(el)` runs at touchdown; the element stays for the caller.
 */
export function throwBlock(
  layer,
  { from, to, size = 28, color, white = false, lift = 60, onLand },
) {
  const el = eyeBlock({ size, color, white, cls: 'eb-fly' })
  layer.append(el)
  const place = (x, y, r = 0, extra = '') => {
    el.style.transform = `translate3d(${x - size / 2}px, ${y - size / 2}px, 0) rotate(${r}deg)${extra}`
  }
  let cancelBody = () => {}
  let cancelled = false
  const done = new Promise((resolve) => {
    if (reducedMotion()) {
      place(to.x, to.y)
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 }).finished.then(() => {
        if (!cancelled) onLand?.(el)
        resolve(el)
      })
      return
    }
    const apex = Math.min(from.y, to.y) - lift
    const vy = -Math.sqrt(2 * GRAVITY * (from.y - apex))
    const T = -vy / GRAVITY + Math.sqrt((2 * (to.y - apex)) / GRAVITY)
    const vx = (to.x - from.x) / T
    const spin = Math.sign(vx || 1) * 16
    place(from.x, from.y)
    let t0 = 0
    cancelBody = addBody((now) => {
      if (cancelled || !el.isConnected) {
        resolve(el)
        return false
      }
      if (!t0) t0 = now
      const t = Math.min(T, (now - t0) / 1000)
      const x = from.x + vx * t
      const y = from.y + vy * t + 0.5 * GRAVITY * t * t
      place(x, y, Math.sin((Math.PI * t) / T) * spin)
      if (t >= T) {
        onLand?.(el)
        resolve(el)
        return false
      }
      return true
    })
  })
  return {
    el,
    done,
    cancel() {
      cancelled = true
      cancelBody()
      el.remove()
    },
  }
}

/** The block sinks into a bin: squash, then shrink and fade into the opening (120ms). */
export function sinkInto(el) {
  const base = el.style.transform.replace(/ rotate\([^)]*\)/, '')
  const a = el.animate(
    [
      { transform: `${base} scale(1.15, 0.8)`, opacity: 1 },
      { transform: `${base} translateY(14px) scale(0.6)`, opacity: 0 },
    ],
    { duration: reducedMotion() ? 150 : 140, easing: EASE_OUT, fill: 'forwards' },
  )
  a.finished.then(
    () => el.remove(),
    () => el.remove(),
  )
  return a
}

/* ------------------------------------------------------------------------------------------ */
/* Scoreboard odometer: every digit rolls vertically with `roll`, with real carries            */

export class Odometer {
  constructor(value = 0, { label = (v) => String(v) } = {}) {
    this.label = label
    this.target = value
    this.el = h('span.odo')
    this.sr = h('span.sr')
    this.cols = h('span.odo-cols', { 'aria-hidden': 'true' })
    this.el.append(this.sr, this.cols)
    this.spring = new Spring(value, SP.roll, 0.004)
    this.spring.onChange((v) => this.render(v))
    this.build(String(Math.round(value)).length)
    this.render(value)
    this.sr.textContent = this.label(value)
  }
  build(n) {
    this.cols.textContent = ''
    this.strips = []
    for (let k = n - 1; k >= 0; k--) {
      const strip = h('span.odo-strip', ...'01234567890'.split('').map((d) => h('span', d)))
      this.cols.append(h('span.odo-col', strip))
      this.strips[k] = strip
    }
    this.n = n
  }
  render(v) {
    v = Math.max(0, v)
    let lower = v % 10
    for (let k = 0; k < this.n; k++) {
      let d
      if (k === 0) d = lower
      else {
        d = (Math.floor(v / 10 ** k) % 10) + Math.max(0, lower - 9)
        lower = d
      }
      const strip = this.strips[k]
      strip.style.transform = `translateY(${(-d * 100) / 11}%)`
      if (k > 0)
        strip.parentElement.style.opacity = String(Math.min(1, Math.max(0, v - (10 ** k - 1))))
    }
  }
  /** Rolls to `value` (or jumps when `animate` is false or motion is reduced). */
  set(value, { animate = true, from } = {}) {
    this.target = value
    this.sr.textContent = this.label(value)
    const n = String(Math.round(Math.max(value, from ?? 0, this.spring.value))).length
    if (n !== this.n) this.build(Math.max(n, String(Math.round(value)).length))
    if (from !== undefined) this.spring.set(from)
    if (!animate || reducedMotion()) {
      this.spring.set(value)
      if (String(Math.round(value)).length !== this.n) this.build(String(Math.round(value)).length)
      this.render(value)
      if (!animate) return Promise.resolve()
      this.el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 150 })
      return Promise.resolve()
    }
    return this.spring.to(value).then(() => {
      const len = String(Math.round(value)).length
      if (len !== this.n && this.target === value) {
        this.build(len)
        this.render(value)
      }
    })
  }
}

/** CSS custom properties for the press spring, so :active can release with it. */
export function installPressEasing(root = document.documentElement) {
  const p = springEasing(SP.press)
  root.style.setProperty('--press-ease', p.easing)
  root.style.setProperty('--press-dur', `${p.duration}ms`)
  const s = springEasing(SP.sheet)
  root.style.setProperty('--sheet-ease', s.easing)
  root.style.setProperty('--sheet-dur', `${s.duration}ms`)
}

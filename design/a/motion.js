/**
 * Motion vocabulary for A안. Every spring and curve here comes from DESIGN.md "움직임".
 * Reduced motion: bouncy springs become `sheet`, moves become a 150ms fade (spring.js does the
 * same for Spring/springAnimate), and the only loop (체리's blink) stops.
 */
import { Spring, reducedMotion, springEasing } from '../shared/spring.js'

export const S = {
  press: { dampingRatio: 0.5, response: 0.32 },
  pop: { dampingRatio: 0.45, response: 0.38 },
  back: { dampingRatio: 0.6, response: 0.42 },
  fly: { dampingRatio: 1, response: 0.32 },
  rise: { dampingRatio: 0.7, response: 0.42 },
  hop: { dampingRatio: 0.4, response: 0.45 },
  fill: { dampingRatio: 0.8, response: 0.5 },
  sheet: { dampingRatio: 1, response: 0.3 },
  count: { dampingRatio: 0.85, response: 0.6 },
}

/** Press-down and screen-in curve (DESIGN.md: 70ms / 220ms). */
export const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
/** On-screen back-and-forth: 체리 shaking the sieve. */
export const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)'

export const params = new URLSearchParams(location.search)
export const STATIC = params.has('static') && params.get('static') !== '0'

export const reduced = () => reducedMotion()

/** A spring by name, swapped for `sheet` when the user asks for less motion. */
export function spring(name) {
  return reduced() && name !== 'fly' ? S.sheet : S[name]
}

/** CSS easing + duration for a named spring: { easing, duration }. */
export function ease(name, velocity = 0) {
  return springEasing(spring(name), { velocity })
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Gives a resting value a kick: it leaves 0 with `velocity` and springs back to 0. Used for pops
 * (scale +0.15 and back) and hops (up and back). Resolves when settled.
 */
export function kick(name, velocity, onValue, eps = 0.001) {
  if (reduced()) {
    onValue(0)
    return Promise.resolve()
  }
  const s = new Spring(0, S[name], eps)
  s.onChange((v) => onValue(v))
  return s.to(0, { velocity })
}

/**
 * Velocity that makes a kicked spring peak at `peak` (in the value's units). Closed form for an
 * underdamped spring released from rest position with an initial velocity.
 */
export function kickFor(name, peak) {
  const { dampingRatio: z, response } = S[name]
  const w0 = (2 * Math.PI) / response
  const wd = w0 * Math.sqrt(1 - z * z)
  const t = Math.atan2(wd, z * w0) / wd
  const gain = (Math.exp(-z * w0 * t) * Math.sin(wd * t)) / wd
  return peak / gain
}

/** Plays keyframes on a named spring with WAAPI (fade only under reduced motion). */
export function play(el, keyframes, name, opts = {}) {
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
    composite: opts.composite ?? 'replace',
  })
}

/* ---------------------------------------------------------------------------------------------
 * Rolling numbers (DESIGN.md: "자리마다 세로로 굴러요"). Each digit is a column of 0–9 repeated
 * three times; the column slides with the `count` spring (or `pop` for small tally changes).
 * Going up rolls upward, going down rolls downward. Commas, dots and units stay still.
 * ------------------------------------------------------------------------------------------- */

const REPEAT = 3
const CELL = 1.15 // em; must match .roll-vis line-height in board.css

export class Roll {
  /**
   * @param {HTMLElement} el   gets the columns; keeps its own font
   * @param {number} value
   * @param {{ format?: (n: number) => string }} opts
   */
  constructor(el, value = 0, { format = (n) => String(n) } = {}) {
    this.el = el
    this.format = format
    this.value = value
    this.cols = []
    this.shape = ''
    el.classList.add('roll')
    this.sr = document.createElement('span')
    this.sr.className = 'sr-only'
    this.build(format(value))
  }

  build(text) {
    this.el.textContent = ''
    this.cols = []
    this.shape = text.replace(/[0-9]/g, '0')
    const vis = document.createElement('span')
    vis.className = 'roll-vis'
    vis.setAttribute('aria-hidden', 'true')
    for (const ch of text) {
      if (ch >= '0' && ch <= '9') {
        const col = document.createElement('span')
        col.className = 'roll-col'
        const strip = document.createElement('span')
        strip.className = 'roll-strip'
        let cells = ''
        for (let r = 0; r < REPEAT; r++) for (let d = 0; d < 10; d++) cells += `<span>${d}</span>`
        strip.innerHTML = cells
        col.appendChild(strip)
        vis.appendChild(col)
        const c = { strip, idx: Number(ch) }
        this.place(c, false)
        this.cols.push(c)
      } else {
        const s = document.createElement('span')
        s.className = 'roll-ch'
        s.textContent = ch
        vis.appendChild(s)
      }
    }
    this.el.appendChild(vis)
    this.sr.textContent = text
    this.el.appendChild(this.sr)
  }

  place(c, animate, spring = 'count') {
    if (animate) {
      const { easing, duration } = ease(spring)
      c.strip.style.transition = `transform ${duration}ms ${easing}`
    } else {
      c.strip.style.transition = 'none'
    }
    c.strip.style.transform = `translateY(${-c.idx * CELL}em)`
  }

  /** Jump to a value without motion. */
  snap(value) {
    this.value = value
    this.build(this.format(value))
  }

  /**
   * Roll to `value`. `from` restarts the count (e.g. 0 when a screen comes into view); the lower
   * digits then spin extra turns, so it reads as counting rather than swapping.
   */
  to(value, { from, spring = 'count' } = {}) {
    if (reduced()) {
      // Less motion: no rolling, the new number fades in.
      const changed = value !== this.value
      this.snap(value)
      if (changed)
        this.el.firstChild?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 150 })
      return
    }
    const start = from ?? this.value
    const text = this.format(value)
    const up = value >= start
    const rebuild = from !== undefined || text.replace(/[0-9]/g, '0') !== this.shape
    if (rebuild) {
      const startText = this.format(start)
      this.build(startText.length === text.length ? startText : text.replace(/[0-9]/g, '0'))
      void this.el.offsetWidth // commit the start position before animating
    }
    this.value = value
    this.sr.textContent = text
    const targets = [...text].filter((ch) => ch >= '0' && ch <= '9').map(Number)
    targets.forEach((d, i) => {
      const c = this.cols[i]
      if (!c) return
      // Leftmost digit moves least; each place to the right spins one more turn (max two).
      const extra = from !== undefined ? Math.min(2, i) : 0
      let next
      if (up) {
        if (c.idx >= 10) {
          c.idx %= 10
          this.place(c, false)
          void c.strip.offsetWidth
        }
        next = c.idx + ((d - c.idx + 10) % 10) + extra * 10
      } else {
        if (c.idx < 10) {
          c.idx += 10 * (REPEAT - 1)
          this.place(c, false)
          void c.strip.offsetWidth
        }
        next = c.idx - ((c.idx - d + 10) % 10)
      }
      next = Math.max(0, Math.min(REPEAT * 10 - 1, next))
      if (next !== c.idx) {
        c.idx = next
        this.place(c, true, spring)
      }
    })
  }
}

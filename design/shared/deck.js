/**
 * A swipeable card stack for the design boards. The gesture physics are shared by every
 * direction (same rules as src/lib/swipe.ts: commit at 30% of the card, release velocity is
 * projected so a short flick commits), so boards differ only in how cards look and what happens
 * around a decision.
 *
 *   const deck = createDeck(el, {
 *     items, render: (item) => HTMLElement,
 *     onDrag({ dx, dy, dir, progress, card, item, phase }),  // every frame the top card moves
 *     onArm(dir | null, card, item),     // crossed the commit line while held (haptic moment)
 *     onDecide(dir, item, card),         // committed; card is leaving ('right' | 'left' | 'up')
 *     onUndo(item, dir, card),           // card is flying back in
 *     onTap(item, card), onEmpty(),
 *     springs: { back, fly, rise, lift }, lift: 1.02,
 *   })
 *   deck.swipe('right'); deck.undo(); await deck.nudge('left'); deck.reset()
 *
 * `el` must be position: relative with a size; cards fill it (inset: 0).
 * Keyboard (when `el` has focus): ← unsub, → keep, ↑ later, Z / Backspace undo, Enter tap.
 */
import { Spring, project, releaseVelocity, reducedMotion, rubberband } from './spring.js'

const COMMIT = 0.3
const TAP_SLOP = 8
const DECEL = 0.99
const ROT_PER_WIDTH = 22
const MAX_ROT = 14

export const DECISION = { right: 'keep', left: 'unsub', up: 'skip' }

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

function progressOf(dx, dy, w, h) {
  const px = w > 0 ? Math.abs(dx) / (w * COMMIT) : 0
  const py = h > 0 ? -dy / (h * COMMIT) : 0
  return { right: dx > 0 ? px : 0, left: dx < 0 ? px : 0, up: Math.max(0, py) }
}

function dominant(dx, dy, w, h) {
  const p = progressOf(dx, dy, w, h)
  const hd = p.right > 0 ? 'right' : p.left > 0 ? 'left' : null
  const hp = hd ? p[hd] : 0
  if (p.up > hp) return 'up'
  return hd
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export function createDeck(el, opts) {
  const {
    items,
    render,
    depth = 3,
    pose = (d) => ({ scale: 1 - d * 0.045, y: d * 14, opacity: d < depth - 1 ? 1 : 0 }),
    lift = 1.02,
    onDrag = () => {},
    onArm = () => {},
    onDecide = () => {},
    onUndo = () => {},
    onTap = () => {},
    onEmpty = () => {},
    onGrab = () => {},
  } = opts
  const S = {
    back: { dampingRatio: 0.6, response: 0.42 },
    fly: { dampingRatio: 1, response: 0.32 },
    rise: { dampingRatio: 0.7, response: 0.42 },
    lift: { dampingRatio: 0.7, response: 0.25 },
    ...(opts.springs ?? {}),
  }

  let index = 0
  let cards = []
  const history = []
  let drag = null
  let leaving = 0

  function makeCard(item) {
    const node = render(item)
    node.classList.add('deck-card')
    Object.assign(node.style, {
      position: 'absolute',
      inset: '0',
      touchAction: 'none',
      willChange: 'transform',
      transition: 'opacity 200ms cubic-bezier(0.23, 1, 0.32, 1)',
    })
    const c = {
      node,
      item,
      sign: 1,
      x: new Spring(0, S.back),
      y: new Spring(0, S.back),
      py: new Spring(0, S.rise),
      s: new Spring(1, S.rise, 0.001),
      phase: 'idle',
    }
    c.apply = () => {
      const w = node.offsetWidth || 1
      const h = node.offsetHeight || 1
      const r = clamp((c.x.value / w) * ROT_PER_WIDTH, -MAX_ROT, MAX_ROT) * c.sign
      node.style.transform = `translate3d(${c.x.value}px, ${c.y.value + c.py.value}px, 0) rotate(${r}deg) scale(${c.s.value})`
      if (c === cards[0] || c.phase === 'fly') {
        const dir = dominant(c.x.value, c.y.value, w, h)
        const progress = dir ? progressOf(c.x.value, c.y.value, w, h)[dir] : 0
        onDrag({ dx: c.x.value, dy: c.y.value, dir, progress, card: node, item, phase: c.phase })
      }
    }
    for (const sp of [c.x, c.y, c.py, c.s]) sp.onChange(c.apply)
    attach(c)
    return c
  }

  function setPose(c, d, animate) {
    const p = pose(d)
    c.node.style.zIndex = String(depth - d)
    c.node.style.opacity = String(p.opacity)
    c.node.setAttribute('aria-hidden', d === 0 ? 'false' : 'true')
    c.node.style.pointerEvents = d === 0 ? 'auto' : 'none'
    if (animate) {
      c.py.to(p.y, { params: S.rise })
      c.s.to(p.scale, { params: S.rise })
    } else {
      c.py.set(p.y)
      c.s.set(p.scale)
    }
  }

  function build() {
    for (const c of cards) c.node.remove()
    cards = []
    for (let d = 0; d < depth && index + d < items.length; d++) {
      const c = makeCard(items[index + d])
      cards.push(c)
      el.appendChild(c.node)
      setPose(c, d, false)
      c.apply()
    }
  }

  function advance() {
    cards.shift()
    index++
    const next = items[index + cards.length]
    if (next && cards.length < depth) {
      const c = makeCard(next)
      cards.push(c)
      el.insertBefore(c.node, el.firstChild)
      setPose(c, depth - 1, false)
      c.apply()
    }
    cards.forEach((c, d) => setPose(c, d, true))
    if (!cards.length) onEmpty()
  }

  async function flyOut(c, dir, vx = 0, vy = 0) {
    const w = c.node.offsetWidth
    const h = c.node.offsetHeight
    c.phase = 'fly'
    c.node.style.zIndex = '50'
    c.node.style.pointerEvents = 'none'
    c.node.setAttribute('aria-hidden', 'true')
    leaving++
    history.push({ item: c.item, dir })
    onDecide(dir, c.item, c.node)
    advance()
    if (reducedMotion()) {
      await c.node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' })
        .finished
    } else {
      const minV = 1800
      const tx = dir === 'right' ? w * 1.6 + 160 : dir === 'left' ? -(w * 1.6 + 160) : c.x.value
      const ty = dir === 'up' ? -(h * 1.5 + 160) : c.y.value + project(vy, DECEL) * 0.25
      const v = dir === 'right' ? Math.max(vx, minV) : dir === 'left' ? Math.min(vx, -minV) : vx
      const v2 = dir === 'up' ? Math.min(vy, -minV) : vy
      await Promise.all([
        c.x.to(tx, { params: S.fly, velocity: v }),
        c.y.to(ty, { params: S.fly, velocity: v2 }),
      ])
    }
    c.node.remove()
    leaving--
  }

  function attach(c) {
    const { node } = c
    node.addEventListener('pointerdown', (e) => {
      if (c !== cards[0] || drag) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      node.setPointerCapture(e.pointerId)
      const rect = node.getBoundingClientRect()
      c.sign = e.clientY - rect.top < rect.height / 2 ? 1 : -1
      c.x.stop()
      c.y.stop()
      c.phase = 'drag'
      drag = {
        c,
        id: e.pointerId,
        sx: e.clientX - c.x.value,
        sy: e.clientY - c.y.value,
        moved: false,
        armed: null,
        samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
      }
      c.s.to(lift, { params: S.lift })
      onGrab(node, c.item)
    })
    node.addEventListener('pointermove', (e) => {
      if (!drag || drag.c !== c || e.pointerId !== drag.id) return
      const dx = e.clientX - drag.sx
      const rawY = e.clientY - drag.sy
      if (!drag.moved && Math.hypot(dx, rawY) < TAP_SLOP) return
      drag.moved = true
      const h = node.offsetHeight
      const w = node.offsetWidth
      const dy = rawY > 0 ? rubberband(rawY, h) : rawY
      drag.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
      if (drag.samples.length > 12) drag.samples.shift()
      c.x.set(dx)
      c.y.set(dy)
      const dir = dominant(dx, dy, w, h)
      const p = dir ? progressOf(dx, dy, w, h)[dir] : 0
      const armed = drag.armed && drag.armed === dir ? (p >= 0.9 ? dir : null) : p >= 1 ? dir : null
      if (armed !== drag.armed) {
        drag.armed = armed
        onArm(armed, node, c.item)
      }
    })
    const end = (e) => {
      if (!drag || drag.c !== c || e.pointerId !== drag.id) return
      const d = drag
      drag = null
      c.s.to(1, { params: S.lift })
      if (!d.moved) {
        c.phase = 'idle'
        onTap(c.item, node)
        return
      }
      const { vx, vy } = releaseVelocity(d.samples, e.timeStamp)
      const w = node.offsetWidth
      const h = node.offsetHeight
      const px = c.x.value + project(vx, DECEL)
      const py = c.y.value + project(vy, DECEL)
      const dir = dominant(px, py, w, h)
      const commit = dir && progressOf(px, py, w, h)[dir] > 1 ? dir : null
      if (d.armed && !commit) onArm(null, node, c.item)
      if (commit) {
        void flyOut(c, commit, vx, vy)
      } else {
        c.phase = 'settle'
        c.x.to(0, { params: S.back, velocity: vx })
        c.y.to(0, { params: S.back, velocity: vy }).then(() => {
          if (c.phase === 'settle') c.phase = 'idle'
        })
      }
    }
    node.addEventListener('pointerup', end)
    node.addEventListener('pointercancel', end)
  }

  function swipe(dir) {
    const c = cards[0]
    if (!c || drag) return false
    c.sign = 1
    const v = 2600
    void flyOut(c, dir, dir === 'right' ? v : dir === 'left' ? -v : 0, dir === 'up' ? -v : 0)
    return true
  }

  /** Leans the top card toward `dir` (stamps show), then commits. For demos and coach marks. */
  async function nudge(dir, { commit = true, amount = 0.42, hold = 420 } = {}) {
    const c = cards[0]
    if (!c || drag) return
    const w = c.node.offsetWidth
    const h = c.node.offsetHeight
    c.sign = 1
    c.phase = 'settle'
    const lean = { dampingRatio: 0.85, response: 0.5 }
    const tx = dir === 'right' ? w * amount : dir === 'left' ? -w * amount : 0
    const ty = dir === 'up' ? -h * amount * 0.6 : 0
    await Promise.all([c.x.to(tx, { params: lean }), c.y.to(ty, { params: lean })])
    await wait(hold)
    if (commit) swipe(dir)
    else {
      await Promise.all([c.x.to(0, { params: S.back }), c.y.to(0, { params: S.back })])
      c.phase = 'idle'
    }
  }

  async function undo() {
    const last = history.pop()
    if (!last || drag) return false
    index--
    if (cards.length >= depth) cards.pop().node.remove()
    const c = makeCard(last.item)
    const w = el.offsetWidth
    const h = el.offsetHeight
    cards.unshift(c)
    el.appendChild(c.node)
    cards.forEach((cc, d) => setPose(cc, d, cc !== c))
    onUndo(last.item, last.dir, c.node)
    if (reducedMotion()) {
      c.apply()
      c.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
      return true
    }
    c.phase = 'settle'
    c.x.set(last.dir === 'right' ? w * 1.3 : last.dir === 'left' ? -w * 1.3 : 0)
    c.y.set(last.dir === 'up' ? -h * 1.1 : 0)
    await Promise.all([c.x.to(0, { params: S.back }), c.y.to(0, { params: S.back })])
    c.phase = 'idle'
    return true
  }

  function reset() {
    index = 0
    history.length = 0
    build()
  }

  el.tabIndex = el.tabIndex >= 0 ? el.tabIndex : 0
  el.addEventListener('keydown', (e) => {
    const map = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up' }
    if (map[e.key]) {
      e.preventDefault()
      swipe(map[e.key])
    } else if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') {
      e.preventDefault()
      void undo()
    } else if (e.key === 'Enter' && cards[0]) {
      onTap(cards[0].item, cards[0].node)
    }
  })

  build()
  return {
    swipe,
    undo,
    nudge,
    reset,
    get index() {
      return index
    },
    get decided() {
      return history.length
    },
    get history() {
      return history.slice()
    },
    get busy() {
      return leaving > 0 || !!drag
    },
  }
}

/**
 * B안 screens other than the deck: home, plan, result (스티커북), insights (칭찬 도장판), parts.
 */
import { byId, insights, plan, result } from '../shared/data.js'
import { avatar, expression, flowerStamp, icon, tape, tilt } from './stickers.js'
import {
  SP,
  STATIC,
  Spring,
  clamp,
  countUp,
  fadeIn,
  lerp,
  pop,
  reducedMotion,
  showNumber,
  slapIn,
  springAnimate,
  springEasing,
  unit,
  wait,
} from './motion.js'

const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}
const $ = (root, sel) => root.querySelector(sel)
const $$ = (root, sel) => [...root.querySelectorAll(sel)]
const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

/** Counters inside a unit: [data-count-to] rolls from 0 when the unit enters. */
function counters(root) {
  const list = $$(root, '[data-count-to]').map((n) => ({
    n,
    to: Number(n.dataset.countTo),
    decimals: n.dataset.format === '1' ? 1 : 0,
  }))
  return {
    reset: () => list.forEach((c) => showNumber(c.n, c.to, c.decimals)),
    prime: () => list.forEach((c) => showNumber(c.n, 0, c.decimals)),
    enter: () => list.forEach((c) => countUp(c.n, c.to, { decimals: c.decimals })),
  }
}

/* ---------- logo ---------- */

export function setupLogos() {
  for (const host of document.querySelectorAll('[data-logo]')) {
    const mark = el('span', 'logo-mark')
    mark.innerHTML = expression('keep', 36, { label: false })
    mark.style.rotate = '-6deg'
    mark.dataset.enter = 'slap'
    host.append(mark, el('span', 'logo-word', 'Subsift'))
  }
}

/* ---------- home ---------- */

const HOME_AVATARS = [
  { id: 'ch0', x: 76, y: 0, s: 56 },
  { id: 'ch4', x: 24, y: 24, s: 44 },
  { id: 'ch1', x: 122, y: 54, s: 44 },
  { id: 'ch8', x: 62, y: 66, s: 50 },
  { id: 'ch2', x: 18, y: 86, s: 36 },
  { id: 'ch9', x: 114, y: 108, s: 40 },
  { id: 'ch3', x: 64, y: 124, s: 32 },
]

export function setupHome(screen) {
  const tile = $(screen, '.tile-sift')
  tile.prepend(tape('sky', { angle: -4 }))
  const box = $(screen, '[data-slot="home-avatars"]')
  for (const a of HOME_AVATARS) {
    const av = avatar(byId[a.id], a.s, { angle: tilt(a.id + 'home', 6) })
    av.style.left = `${a.x}px`
    av.style.top = `${a.y}px`
    av.dataset.enter = 'slap'
    box.append(av)
  }
  // Dot-sticker heatmap: 7 days × 4 quarters of the day, from the insights heat data. The busiest
  // dot is a sticker.
  const dots = $(screen, '[data-slot="home-dots"]')
  const quarters = [0, 6, 12, 18].map((a) =>
    insights.heat.map((row) => row.slice(a, a + 6).reduce((s, v) => s + v, 0)),
  )
  const max = Math.max(...quarters.flat())
  for (let r = 0; r < 4; r++) {
    for (let d = 0; d < 7; d++) {
      const v = quarters[r][d]
      const dot = el('i')
      dot.dataset.l = String(Math.min(3, Math.floor((v / max) * 4)))
      if (v === max) dot.className = 'dot-top'
      dots.append(dot)
    }
  }
  const c = counters(screen)
  unit(screen, c)
}

/* ---------- segmented control (ink pill slides with `slide`) ---------- */

export function segmented(root, onChange = () => {}) {
  const opts = $$(root, ':scope > button')
  const pill = el('span', 'seg-pill')
  pill.setAttribute('aria-hidden', 'true')
  for (const o of opts) pill.append(el('span', '', o.textContent))
  root.append(pill)
  let index = Math.max(
    0,
    opts.findIndex((o) => o.getAttribute('aria-checked') === 'true'),
  )
  const pos = new Spring(index, SP.slide, 0.001)
  const draw = (x) => {
    const n = opts.length
    const left = (x / n) * 100
    const right = ((n - 1 - x) / n) * 100
    pill.style.clipPath = `inset(0 ${right}% 0 ${left}% round 999px)`
  }
  pos.onChange(draw)
  draw(index)
  const set = (i, { silent = false, animate = true } = {}) => {
    index = i
    opts.forEach((o, k) => o.setAttribute('aria-checked', String(k === i)))
    if (animate) pos.to(i, { params: SP.slide })
    else pos.set(i)
    if (!silent) onChange(i, opts[i])
  }
  opts.forEach((o, i) => o.addEventListener('click', () => index !== i && set(i)))
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const i = clamp(index + (e.key === 'ArrowRight' ? 1 : -1), 0, opts.length - 1)
    set(i)
    opts[i].focus()
  })
  return {
    set,
    get index() {
      return index
    },
  }
}

/* ---------- plan ---------- */

const ACTIONS = [
  { a: 'unsub', label: '구독 취소', icon: 'x', says: '구독 취소에 넣어요', tape: 'coral' },
  { a: 'sift', label: '직접', icon: 'palm', says: '카드로 직접 넘겨요', tape: 'sky' },
  { a: 'keep', label: '유지', icon: 'check', says: '유지로 둬요', tape: 'mint' },
]
const PLAN_LINES = {
  rec: '애매한 채널만 넘겨 보고, 나머지는 알아서 나눠 둘게요.',
  all: '40장을 하나씩 다 넘겨 볼게요.',
  custom: '분류마다 어떻게 할지 직접 골라요.',
}

/** One 분류 card. `onPick(action)` fires when the user picks another sticker. */
export function groupCard(g, action, onPick) {
  const card = el('article', 'group paper')
  card.dataset.group = g.key
  const tab = el('span', 'group-tab')
  for (const x of ACTIONS) {
    const t = tape(x.tape, { angle: 87 })
    t.dataset.a = x.a
    t.style.opacity = x.a === action ? '1' : '0'
    tab.append(t)
  }
  card.append(tab)
  const top = el('div', 'group-top')
  const name = el('div', 'group-name')
  name.append(el('h3', 't-sub', g.name), el('span', 'group-count', String(g.ids.length)))
  const info = el('button', 'btn-info')
  info.type = 'button'
  info.setAttribute('aria-label', `${g.name} 기준: ${g.rule}`)
  info.title = g.rule
  info.innerHTML = icon('info')
  const choice = el('div', 'choice')
  choice.setAttribute('role', 'radiogroup')
  choice.setAttribute('aria-label', `${g.name} 정리 방법`)
  const btns = {}
  for (const x of ACTIONS) {
    const b = el('button', `choice-btn c-${x.a}`)
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-label', x.label)
    b.setAttribute('aria-checked', String(x.a === action))
    b.innerHTML = `<span class="choice-slot">${icon(x.icon)}</span><span class="choice-on">${icon(x.icon)}</span>`
    b.addEventListener('click', () => onPick(x.a))
    btns[x.a] = b
    choice.append(b)
  }
  top.append(name, info, choice)
  const says = el('p', 'group-says', ACTIONS.find((x) => x.a === action).says)
  says.dataset.a = action
  const stack = el('div', 'stack')
  const shown = g.ids.length > 11 ? g.ids.slice(0, 10) : g.ids
  for (const id of shown) stack.append(avatar(byId[id], 32, { angle: 0 }))
  if (shown.length < g.ids.length)
    stack.append(el('span', 'stack-more', `+${g.ids.length - shown.length}`))
  card.append(top, says, stack)

  let current = action
  /** Switch stickers: the new one slaps on, the old one peels off. */
  const show = (a, animate = true) => {
    if (a === current) return
    const prev = btns[current]
    const next = btns[a]
    prev.setAttribute('aria-checked', 'false')
    next.setAttribute('aria-checked', 'true')
    for (const t of tab.children) t.style.opacity = t.dataset.a === a ? '1' : '0'
    says.textContent = ACTIONS.find((x) => x.a === a).says
    says.dataset.a = a
    if (animate && !STATIC) {
      const off = $(prev, '.choice-on')
      const { easing, duration } = springEasing(SP.peel)
      if (reducedMotion()) {
        off.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150 })
      } else {
        off.animate(
          [
            { opacity: 1, scale: '1', translate: '0 0' },
            { opacity: 1, scale: '1.08', translate: '0 -3px', offset: 0.45 },
            { opacity: 0, scale: '1.1', translate: '0 -10px' },
          ],
          { easing, duration: duration + 80 },
        )
      }
      slapIn($(next, '.choice-on'))
    }
    current = a
  }
  return {
    card,
    show,
    get action() {
      return current
    },
  }
}

export function setupPlan(screen) {
  const groupsHost = $(screen, '[data-slot="groups"]')
  const rec = Object.fromEntries(plan.groups.map((g) => [g.key, g.action]))
  const state = { ...rec }
  const cards = {}
  const seg = segmented($(screen, '[data-seg="plan"]'), (i, o) => applyMode(o.dataset.mode))
  for (const g of plan.groups) {
    const gc = groupCard(g, state[g.key], (a) => {
      if (state[g.key] === a) return
      state[g.key] = a
      gc.show(a)
      seg.set(2, { silent: true })
      line('custom')
      totals()
    })
    cards[g.key] = gc
    groupsHost.append(gc.card)
  }

  // Ratio bar: three cells clipped out of one pill, sizes sprung with `slide`.
  const bar = $(screen, '[data-ratio]')
  const cells = { unsub: $(bar, '.r-unsub'), sift: $(bar, '.r-sift'), keep: $(bar, '.r-keep') }
  const sums = () => {
    const s = { unsub: 0, sift: 0, keep: 0 }
    for (const g of plan.groups) s[state[g.key]] += g.ids.length
    return s
  }
  const first = sums()
  const sa = new Spring(first.unsub, SP.slide, 0.01)
  const sb = new Spring(first.sift, SP.slide, 0.01)
  const drawBar = () => {
    const W = bar.offsetWidth || 310
    const total = plan.total
    const a = (Math.max(0, sa.value) / total) * W
    const b = (Math.max(0, sb.value) / total) * W
    const edges = [0, a, a + b, W]
    const names = ['unsub', 'sift', 'keep']
    const live = names.filter((n, i) => edges[i + 1] - edges[i] > 0.5)
    names.forEach((n, i) => {
      const L = edges[i] + (i > 0 ? 1.5 : 0)
      const R = W - edges[i + 1] + (i < 2 ? 1.5 : 0)
      const lr = live[0] === n ? 10 : 3
      const rr = live[live.length - 1] === n ? 10 : 3
      cells[n].style.clipPath =
        edges[i + 1] - edges[i] <= 0.5
          ? 'inset(0 100% 0 0)'
          : `inset(0 ${Math.max(0, R)}px 0 ${Math.max(0, L)}px round ${lr}px ${rr}px ${rr}px ${lr}px)`
    })
  }
  sa.onChange(drawBar)
  sb.onChange(drawBar)
  requestAnimationFrame(drawBar)

  const siftEls = $$(screen, '[data-bind="sift"]')
  const headEl = $(screen, '.plan-big .t-title')
  const ctaEl = $(screen, '[data-bind="cta"]')
  const nEls = {
    unsub: $(screen, '[data-bind="n-unsub"]'),
    sift: $(screen, '[data-bind="n-sift"]'),
    keep: $(screen, '[data-bind="n-keep"]'),
  }
  const lineEl = $(screen, '[data-bind="plan-line"]')
  const line = (mode) => (lineEl.textContent = PLAN_LINES[mode])
  function totals(animate = true) {
    const s = sums()
    for (const k of Object.keys(nEls)) nEls[k].textContent = String(s[k])
    const changed = siftEls[0].textContent !== String(s.sift)
    for (const n of siftEls) n.textContent = String(s.sift)
    // "8장만" reads wrong at 40 (all of them) and at 0, so the line follows the count.
    headEl.textContent =
      s.sift === plan.total
        ? '장을 다 넘겨요'
        : s.sift === 0
          ? '장, 바로 결과로 가요'
          : '장만 넘기면 돼요'
    ctaEl.textContent = s.sift ? `카드 ${s.sift}장 넘기기` : '결과 보기'
    if (animate) {
      sa.to(s.unsub, { params: SP.slide })
      sb.to(s.sift, { params: SP.slide })
      if (changed && !STATIC) pop($(screen, '.circle-sticker'))
    } else {
      sa.set(s.unsub)
      sb.set(s.sift)
    }
  }
  function applyMode(mode, animate = true) {
    line(mode)
    if (mode === 'custom') return
    for (const g of plan.groups) {
      const a = mode === 'all' ? 'sift' : rec[g.key]
      state[g.key] = a
      cards[g.key].show(a, animate)
    }
    totals(animate)
  }
  totals(false)

  unit(screen, {
    reset: () => {
      seg.set(0, { silent: true, animate: false })
      applyMode('rec', false)
    },
    enter: () => {
      // The bar fills left to right; the picked sticker on each card slaps on in turn.
      if (!reducedMotion()) {
        bar.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
          duration: 520,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          delay: 160,
          fill: 'backwards',
        })
      }
      $$(groupsHost, '.group').forEach((c, i) => {
        fadeIn(c, 120 + 50 * i)
        const on = $(c, '.choice-btn[aria-checked="true"] .choice-on')
        if (on) slapIn(on, 320 + 60 * i)
      })
    },
  })
}

/* ---------- result: 스티커북 ---------- */

export function setupResult(screen) {
  const book = $(screen, '.book')
  const grids = { send: $(book, '[data-grid="send"]'), keep: $(book, '[data-grid="keep"]') }
  $(book, '[data-tape="send"]').append(tape('coral', { angle: -3, text: '보낼 채널' }))
  $(book, '[data-tape="keep"]').append(tape('mint', { angle: 2, text: '남길 채널' }))
  const nSend = $(book, '[data-bind="n-send"]')
  const nKeep = $(book, '[data-bind="n-keep"]')
  const fly = el('div', 'fly-layer')
  screen.append(fly)

  // Expression stickers at the head of the result page.
  const cast = $(screen, '[data-slot="result-cast"]')
  for (const [kind, size, x, y, r] of [
    ['unsub', 92, 0, 18, -6],
    ['keep', 84, 76, 0, 5],
  ]) {
    const w = el('span', '')
    w.innerHTML = expression(kind, size)
    const xs = w.firstElementChild
    Object.assign(xs.style, { left: `${x}px`, top: `${y}px`, rotate: `${r}deg` })
    xs.dataset.enter = 'slap'
    cast.append(xs)
  }

  const KEEP_SHOWN = 12
  const sent = new Set(result.unsubIds)
  const moved = [] // unsub channels the user kept, in the order they arrived on 남길 채널
  const slots = new Map()
  // Hand-placed, not gridded: each sticker sits a few px off its cell (fixed per channel).
  const jitter = (id) => [tilt(id + 'jx', 3), tilt(id + 'jy', 3)]

  const makeSlot = (id, movable) => {
    const ch = byId[id]
    const s = el(movable ? 'button' : 'span', 'slot')
    s.dataset.id = id
    if (movable) {
      s.type = 'button'
      s.addEventListener('click', () => move(id))
    }
    const av = avatar(ch, 56, { angle: tilt(id + 'book', 5) })
    const [jx, jy] = jitter(id)
    av.style.translate = `${jx}px ${jy}px`
    s.append(av)
    slots.set(id, s)
    return s
  }
  const more = el('span', 'slot is-more')
  more.append(avatar({ id: 'more', tone: 7, initial: '' }, 56, { angle: 4 }))

  function label(s) {
    const ch = byId[s.dataset.id]
    const here = sent.has(ch.id) ? '보낼 채널' : '남길 채널'
    s.setAttribute(
      'aria-label',
      `${ch.name}, ${here}. 누르면 ${sent.has(ch.id) ? '남길' : '보낼'} 채널로 옮겨요`,
    )
  }

  function layout() {
    grids.send.replaceChildren(
      ...result.unsubIds.filter((id) => sent.has(id)).map((id) => slots.get(id)),
    )
    const kept = result.keepIds.slice(0, KEEP_SHOWN).map((id) => slots.get(id))
    grids.keep.replaceChildren(...kept, ...moved.map((id) => slots.get(id)), more)
    $(more, '.av-letter').textContent = `+${result.keep - KEEP_SHOWN}`
    for (const id of result.unsubIds) label(slots.get(id))
  }

  for (const id of result.unsubIds) makeSlot(id, true)
  for (const id of result.keepIds.slice(0, KEEP_SHOWN)) makeSlot(id, false)
  layout()

  // Counts everywhere follow the same state.
  const factEl = $(screen, '[data-bind="fact"]')
  const ytEl = $(screen, '[data-bind="yt"]')
  const titleEl = $(screen, '[data-bind="list-title"]')
  function paintCounts(animate) {
    const n = sent.size
    const watches = [...sent].reduce((a, id) => a + byId[id].w365, 0)
    nSend.textContent = String(n)
    nKeep.textContent = String(result.total - n)
    factEl.textContent = n
      ? `구독 취소할 ${n}개, 지난 1년 동안 다 합쳐 ${watches}번 봤어요`
      : '구독 취소할 채널이 없어요'
    ytEl.textContent = `YouTube에서 ${n}개 구독 취소하기`
    titleEl.textContent = `구독 취소할 채널 ${n}개`
    if (animate && !STATIC) {
      pop(nSend)
      pop(nKeep)
    }
  }

  /** FLIP helpers: where every slot is now. */
  const rects = () => {
    const m = new Map()
    for (const s of [...slots.values(), more])
      if (s.isConnected) m.set(s, s.getBoundingClientRect())
    return m
  }

  async function move(id, { fromList = false } = {}) {
    const s = slots.get(id)
    const before = rects()
    const from = before.get(s)
    const toSend = !sent.has(id)
    if (toSend) {
      sent.add(id)
      moved.splice(moved.indexOf(id), 1)
    } else {
      sent.delete(id)
      moved.push(id)
    }
    layout()
    paintCounts(true)
    syncRow(id, fromList)
    const after = rects()
    // The rest slide into place with `slide`.
    for (const [node, r0] of before) {
      if (node === s) continue
      const r1 = after.get(node)
      if (!r1) continue
      const dx = r0.left - r1.left
      const dy = r0.top - r1.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      if (reducedMotion()) continue
      springAnimate(node, [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], SP.slide)
    }
    if (STATIC || reducedMotion()) {
      if (!STATIC) s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
      return
    }
    // The sticker itself: peel up, fly over (above both pages), slap down.
    const to = after.get(s)
    const av = $(s, '.av')
    const angle = parseFloat(av.style.rotate) || 0
    const clone = avatar(byId[id], 56, { angle })
    fly.append(clone)
    s.style.opacity = '0'
    const sr = () => screen.getBoundingClientRect()
    const [jx, jy] = jitter(id)
    const a = center(from)
    const b = center(to)
    a.x += jx
    a.y += jy
    b.x += jx
    b.y += jy
    const place = (x, y, rot, sc, lift) => {
      const r = sr()
      clone.style.translate = `${x - r.left - 28}px ${y - r.top - 28}px`
      clone.style.rotate = `${rot}deg`
      clone.style.scale = String(sc)
      clone.style.boxShadow = lift
        ? `var(--shadow-sticker), 0 ${10 + 8 * lift}px ${22 + 10 * lift}px rgb(29 39 66 / ${0.18 * lift})`
        : ''
    }
    const peel = new Spring(0, SP.peel, 0.001)
    peel.onChange((l) => place(a.x, a.y - 6 * l, angle + 4 * l, 1 + 0.08 * l, l))
    place(a.x, a.y, angle, 1, 0)
    await peel.to(1)
    const t = new Spring(0, SP.fly, 0.001)
    // A little arc so it reads as being carried, not dragged along the page.
    t.onChange((v) =>
      place(
        lerp(a.x, b.x, v),
        lerp(a.y - 6, b.y, v) - Math.sin(v * Math.PI) * 28,
        angle + 4 * (1 - v),
        lerp(1.08, 1.25, v),
        1 - v * 0.6,
      ),
    )
    await t.to(1)
    clone.remove()
    s.style.opacity = ''
    springAnimate(av, [{ scale: '1.25' }, { scale: '1' }], SP.slap)
  }

  // List rows: same state, the decision sticker swaps.
  const rowsHost = $(screen, '[data-slot="result-rows"]')
  const rows = new Map()
  for (const id of result.unsubIds) {
    const ch = byId[id]
    const li = el('li')
    const b = el('button', 'row rrow')
    b.type = 'button'
    b.setAttribute('aria-pressed', 'false')
    b.append(avatar(ch, 40, { angle: tilt(id + 'row', 4) }))
    const idBox = el('span', 'rrow-id')
    idBox.append(el('span', 'rrow-name', ch.name), el('span', 'rrow-meta', `지난 1년 ${ch.w365}회`))
    const name = el('span', 'mark-name', '구독 취소')
    const mark = el('span', 'mark')
    mark.innerHTML = `<span class="mark-unsub">${icon('x')}</span><span class="mark-keep">${icon('check')}</span>`
    b.append(idBox, name, mark)
    b.addEventListener('click', () => move(id, { fromList: true }))
    li.append(b)
    rowsHost.append(li)
    rows.set(id, { b, name, mark })
  }
  function syncRow(id, animate) {
    const r = rows.get(id)
    const kept = !sent.has(id)
    r.b.setAttribute('aria-pressed', String(kept))
    r.name.textContent = kept ? '유지' : '구독 취소'
    const on = $(r.mark, kept ? '.mark-keep' : '.mark-unsub')
    const off = $(r.mark, kept ? '.mark-unsub' : '.mark-keep')
    off.style.opacity = '0'
    on.style.opacity = '1'
    if (animate && !STATIC) {
      off.animate(
        [
          { opacity: 1, scale: '1.08', translate: '0 -4px' },
          { opacity: 0, scale: '1.1', translate: '0 -10px' },
        ],
        { ...springEasing(SP.peel) },
      )
      slapIn(on)
    }
  }
  for (const id of result.unsubIds) syncRow(id, false)
  paintCounts(false)

  function resetBook() {
    sent.clear()
    for (const id of result.unsubIds) sent.add(id)
    moved.length = 0
    fly.replaceChildren()
    for (const s of slots.values()) s.style.opacity = ''
    layout()
    for (const id of result.unsubIds) syncRow(id, false)
    paintCounts(false)
  }
  function playBook() {
    const all = [...$$(grids.send, '.slot'), ...$$(grids.keep, '.slot')]
    all.forEach((s, i) => slapIn($(s, '.av'), 80 + 40 * i))
    slapIn(nSend, 40)
    slapIn(nKeep, 80)
    countUp(nSend, sent.size)
    countUp(nKeep, result.total - sent.size)
    $$(book, '.page').forEach((p, i) => fadeIn(p, 40 * i))
  }
  $(book, '[data-book-replay]').addEventListener('click', () => {
    for (const a of book.getAnimations({ subtree: true })) a.cancel()
    resetBook()
    if (!STATIC) playBook()
  })

  unit($(screen, '[data-unit="result-head"]'))
  unit(book, {
    reset: resetBook,
    enter: playBook,
    auto: false,
    prime: () => {
      showNumber(nSend, 0)
      showNumber(nKeep, 0)
    },
  })
}

/* ---------- insights ---------- */

export function setupInsights(screen) {
  $(screen, '[data-slot="moon"]').innerHTML = expression('later', 96)
  const moon = $(screen, '.summary-moon')
  moon.style.rotate = '8deg'
  moon.dataset.enter = 'slap'
  unit($(screen, '[data-unit="ins-top"]'))

  // 칭찬 도장판: 28 rings, 23 stamped (longest streak).
  const board = $(screen, '[data-slot="stamps"]')
  const stamps = []
  for (let i = 0; i < 28; i++) {
    const c = el('span', 'cell')
    if (i < insights.longestStreak) {
      c.classList.add('is-on')
      c.innerHTML = flowerStamp()
      const svg = c.firstElementChild
      svg.style.rotate = `${tilt('stamp' + i, 6)}deg`
      stamps.push(svg)
    }
    board.append(c)
  }
  const streak = $(screen, '[data-unit="streak"]')
  const sc = counters(streak)
  unit(streak, {
    reset: sc.reset,
    prime: sc.prime,
    enter: () => {
      sc.enter()
      stamps.forEach((s, i) => slapIn(s, 120 + 40 * i))
    },
  })
  unit($(screen, '[data-unit="stats"]'), counters($(screen, '[data-unit="stats"]')))

  // Heatmap: 5 sky steps, the busiest cell is a sticker. data.js has a three-way tie at the max
  // (토 0시, 일 0시, 일 23시), so the sticker goes on the cell the summary names: 일요일 밤 11시.
  const heat = $(screen, '[data-slot="heat"]')
  const max = Math.max(...insights.heat.flat())
  const peakDay = insights.days.findIndex((d) => insights.peak.day.startsWith(d))
  const peakHour =
    (Number(/\d+/.exec(insights.peak.hour)[0]) % 12) +
    (/밤|오후|저녁/.test(insights.peak.hour) ? 12 : 0)
  let top = null
  insights.heat.forEach((row, d) => {
    heat.append(el('span', 'heat-day', insights.days[d]))
    row.forEach((v, h) => {
      const c = el('i')
      c.dataset.l = String(v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)))
      if (d === peakDay && h === peakHour) {
        c.className = 'is-top'
        top = c
        c.title = `${insights.peak.day} ${insights.peak.hour}`
      }
      heat.append(c)
    })
  })
  const hours = el('div', 'heat-hours')
  for (const h of [0, 6, 12, 18]) {
    const s = el('span', '', String(h))
    s.style.left = `calc(${(h / 24) * 100}% + 1px)`
    hours.append(s)
  }
  heat.append(hours)
  const scale = $(screen, '[data-slot="heat-scale"]')
  for (let l = 0; l <= 4; l++) {
    const i = el('i')
    i.style.background = `var(--heat-${l})`
    scale.append(i)
  }
  unit($(screen, '[data-unit="heat"]'), { enter: () => top && slapIn(top, 200, 1.4) })

  // 달마다: grey bars, the busiest month is sky with a number sticker.
  const months = $(screen, '[data-slot="months"]')
  const mmax = Math.max(...insights.monthly)
  const bars = []
  let tag = null
  insights.monthly.forEach((v) => {
    const b = el('i')
    b.style.height = `${(v / mmax) * 100}%`
    if (v === mmax) {
      b.className = 'is-top'
      tag = el('span', 'month-tag', `${v}회`)
      b.append(tag)
    }
    bars.push(b)
    months.append(b)
  })
  const labels = el('div', 'month-labels')
  insights.monthLabels.forEach((m, k) => {
    const s = el('span', '', m)
    s.style.left = `calc(${((k * 6) / 23) * 100}% - 2px)`
    labels.append(s)
  })
  months.after(labels)
  unit($(screen, '[data-unit="monthly"]'), {
    enter: () => {
      if (!reducedMotion()) {
        bars.forEach((b, i) =>
          springAnimate(
            b,
            [
              { scale: '1 0.2', opacity: 0 },
              { scale: '1 1', opacity: 1 },
            ],
            SP.rise,
            { delay: 20 * i, fill: 'backwards' },
          ),
        )
      }
      if (tag) slapIn(tag, 520)
    },
  })

  // 많이 본 채널: podium on the page, 4–10 as rows with thin bars.
  const podium = $(screen, '[data-slot="podium"]')
  const order = [1, 0, 2]
  const pods = []
  for (const k of order) {
    const ch = insights.top[k]
    const p = el('div', 'pod')
    const av = avatar(ch, k === 0 ? 72 : 60, { angle: tilt(ch.id + 'pod', 5) })
    av.dataset.enter = 'slap'
    const tabEl = el('span', 'pod-tab')
    tabEl.append(
      tape(k === 0 ? 'butter' : k === 1 ? 'sky' : 'peach', {
        angle: k === 0 ? -3 : 3,
        text: `${k + 1}위`,
      }),
    )
    p.append(av, tabEl, el('span', 'pod-name', ch.name), el('span', 'pod-n', `${ch.watches}회`))
    pods.push(p)
    podium.append(p)
  }
  const list = $(screen, '[data-slot="top-list"]')
  const lead = insights.top[0].watches
  const fills = []
  insights.top.slice(3).forEach((ch, i) => {
    const li = el('li')
    const row = el('div', 'top-row')
    const nameBox = el('span')
    const barEl = el('span', 'top-bar')
    const fill = el('i')
    fill.style.width = `${(ch.watches / lead) * 100}%`
    barEl.append(fill)
    fills.push(fill)
    nameBox.append(el('span', 'top-name', ch.name), barEl)
    row.append(
      el('span', 'top-rank', String(i + 4)),
      avatar(ch, 36, { angle: 0 }),
      nameBox,
      el('span', 'top-n', `${ch.watches}회`),
    )
    li.append(row)
    list.append(li)
  })
  unit($(screen, '[data-unit="top"]'), {
    enter: () => {
      fadeIn(list, 200)
      if (!reducedMotion())
        fills.forEach((f, i) =>
          springAnimate(f, [{ scale: '0 1' }, { scale: '1 1' }], SP.slide, {
            delay: 260 + 40 * i,
            fill: 'backwards',
          }),
        )
    },
  })
  unit($(screen, '[data-unit="shorts"]'))
}

/* ---------- parts ---------- */

const SWATCHES = [
  ['canvas', '--canvas'],
  ['grid', '--grid'],
  ['paper', '--paper'],
  ['raised', '--raised'],
  ['ink', '--ink'],
  ['ink-2', '--ink-2'],
  ['ink-3', '--ink-3'],
  ['sky', '--sky'],
  ['mint-field', '--mint-field'],
  ['butter', '--butter'],
  ['peach', '--peach'],
  ['lilac', '--lilac'],
  ['keep', '--keep'],
  ['unsub', '--unsub'],
  ['later', '--later'],
  ['keep-ink', '--keep-ink'],
  ['unsub-ink', '--unsub-ink'],
  ['outline', '--outline'],
]

export function setupParts(root) {
  const sw = $(root, '[data-slot="swatches"]')
  const paint = () => {
    sw.replaceChildren()
    const cs = getComputedStyle(document.documentElement)
    for (const [name, v] of SWATCHES) {
      const hex = cs.getPropertyValue(v).trim()
      const s = el('div', 'sw')
      const chip = el('span', 'sw-chip')
      chip.style.setProperty('--c', `var(${v})`)
      const t = el('span')
      t.append(el('span', 'sw-name', name), el('span', 'sw-hex', hex))
      s.append(chip, t)
      sw.append(s)
    }
  }
  paint()
  document.addEventListener('b-theme', paint)

  segmented($(root, '[data-seg="demo"]'))

  // One 분류 card to play with.
  const g = plan.groups[2]
  const demo = groupCard(g, 'sift', (a) => demo.show(a))
  $(root, '[data-slot="choice-demo"]').append(demo.card)

  // Toggles: knob slides with `slide`, on = mint.
  for (const t of $$(root, '[data-toggle]')) {
    const knob = $(t, '.toggle-knob')
    const x = new Spring(t.getAttribute('aria-checked') === 'true' ? 1 : 0, SP.slide, 0.001)
    x.onChange((v) => (knob.style.translate = `${v * 28}px 0`))
    knob.style.translate = `${x.value * 28}px 0`
    t.addEventListener('click', (e) => {
      e.preventDefault()
      const on = t.getAttribute('aria-checked') !== 'true'
      t.setAttribute('aria-checked', String(on))
      x.to(on ? 1 : 0, { params: SP.slide })
    })
  }

  // Tape progress.
  const tp = $(root, '[data-progress-demo]')
  const bar = tp.parentElement
  let n = 14
  const p = new Spring(n / 40, SP.slide, 0.0005)
  p.onChange((v) => (tp.style.translate = `${(v - 1) * 100}% 0`))
  tp.style.translate = `${(n / 40 - 1) * 100}% 0`
  $(root, '[data-progress-step]').addEventListener('click', () => {
    n = n >= 40 ? 6 : n + 2
    bar.setAttribute('aria-valuenow', String(n))
    p.to(n / 40, { params: SP.slide })
  })

  // List rows.
  const rows = $(root, '[data-slot="part-rows"]')
  const plain = el('li')
  plain.innerHTML = `<button type="button" class="row">${icon('upload')}<span class="row-label">다른 파일 불러오기</span>${icon('chev-right', 'i-chev')}</button>`
  const ch = byId.ch7
  const li = el('li')
  const b = el('button', 'row rrow')
  b.type = 'button'
  b.setAttribute('aria-pressed', 'false')
  b.append(avatar(ch, 40, { angle: tilt(ch.id + 'row', 4) }))
  const idBox = el('span', 'rrow-id')
  idBox.append(el('span', 'rrow-name', ch.name), el('span', 'rrow-meta', `지난 1년 ${ch.w365}회`))
  const name = el('span', 'mark-name', '구독 취소')
  const mark = el('span', 'mark')
  mark.innerHTML = `<span class="mark-unsub">${icon('x')}</span><span class="mark-keep" style="opacity:0">${icon('check')}</span>`
  b.append(idBox, name, mark)
  b.addEventListener('click', () => {
    const kept = b.getAttribute('aria-pressed') !== 'true'
    b.setAttribute('aria-pressed', String(kept))
    name.textContent = kept ? '유지' : '구독 취소'
    const on = $(mark, kept ? '.mark-keep' : '.mark-unsub')
    const off = $(mark, kept ? '.mark-unsub' : '.mark-keep')
    off.style.opacity = '0'
    on.style.opacity = '1'
    if (!reducedMotion())
      off.animate(
        [
          { opacity: 1, scale: '1.08', translate: '0 -4px' },
          { opacity: 0, scale: '1.1', translate: '0 -10px' },
        ],
        { ...springEasing(SP.peel) },
      )
    slapIn(on)
  })
  li.append(b)
  const top = insights.top[3]
  const tli = el('li')
  tli.innerHTML = ''
  const row = el('div', 'top-row')
  const nb = el('span')
  const bar2 = el('span', 'top-bar')
  const f = el('i')
  f.style.width = `${(top.watches / insights.top[0].watches) * 100}%`
  bar2.append(f)
  nb.append(el('span', 'top-name', top.name), bar2)
  row.append(
    el('span', 'top-rank', '4'),
    avatar(top, 36, { angle: 0 }),
    nb,
    el('span', 'top-n', `${top.watches}회`),
  )
  tli.append(row)
  rows.append(plain, li, tli)

  // Sticker shelf: tap to slap again.
  const shelf = $(root, '[data-slot="shelf"]')
  const item = (node, caption, onTap) => {
    const box = el('div', 'shelf-item')
    const btn = el('button')
    btn.type = 'button'
    btn.dataset.nosquish = ''
    btn.setAttribute('aria-label', caption)
    btn.append(node)
    btn.addEventListener('click', () => onTap(node))
    box.append(btn, el('span', '', caption))
    shelf.append(box)
  }
  const slapAgain = (n) => springAnimate(n, [{ scale: '1.25' }, { scale: '1' }], SP.slap)
  for (const [kind, cap] of [
    ['keep', '유지'],
    ['unsub', '구독 취소'],
    ['later', '나중에'],
  ]) {
    const w = el('span')
    w.innerHTML = expression(kind, 120)
    const xs = w.firstElementChild
    xs.style.rotate = `${kind === 'keep' ? -5 : kind === 'unsub' ? 4 : -3}deg`
    item(xs, cap, (n) => liftAndSlap(n))
  }
  item(avatar(byId.ch4, 64), '프로필 스티커', (n) => liftAndSlap(n))
  const num = el('span', 'num-sticker num-72', '40')
  item(num, '숫자 스티커', (n) => {
    slapAgain(n)
    countUp(n, 40)
  })
  const ms = el('span', 'milestone')
  ms.innerHTML = `${expression('keep', 44, { label: false })}<span>반 왔어요</span>`
  const last = el('span', 'milestone milestone-last')
  last.innerHTML = `${expression('later', 44, { label: false })}<span>마지막 한 장</span>`
  // Both milestones share one shelf spot, stacked, each tappable on its own.
  const box = el('div', 'shelf-item shelf-milestones')
  for (const [node, label] of [
    [ms, '이정표 반 왔어요'],
    [last, '이정표 마지막 한 장'],
  ]) {
    const btn = el('button')
    btn.type = 'button'
    btn.dataset.nosquish = ''
    btn.setAttribute('aria-label', label)
    btn.append(node)
    btn.addEventListener('click', () => milestone(node))
    box.append(btn)
  }
  box.append(el('span', '', '이정표 · 절반, 마지막 카드'))
  shelf.append(box)
}

/** Peel up, hang for a beat, slap back down. */
async function liftAndSlap(n) {
  if (reducedMotion()) return void n.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 150 })
  const { easing, duration } = springEasing(SP.peel)
  const shade = n.querySelector?.('.xs-lift')
  if (shade)
    shade.animate([{ opacity: 0 }, { opacity: 0.34 }], { easing, duration, fill: 'forwards' })
  await n.animate(
    [
      { scale: '1', translate: '0 0' },
      { scale: '1.08', translate: '0 -8px' },
    ],
    { easing, duration, fill: 'forwards' },
  ).finished
  await wait(140)
  for (const a of n.getAnimations()) a.cancel()
  if (shade) for (const a of shade.getAnimations()) a.cancel()
  springAnimate(
    n,
    [
      { scale: '1.25', translate: '0 -4px' },
      { scale: '1', translate: '0 0' },
    ],
    SP.slap,
  )
}

/** 이정표: slaps on, stays 1.6s, peels away, then comes back for the next try. */
async function milestone(n) {
  if (n.dataset.busy) return
  n.dataset.busy = '1'
  slapIn(n)
  await wait(1600)
  const { easing, duration } = springEasing(SP.peel)
  await n.animate(
    [
      { opacity: 1, scale: '1', translate: '0 0' },
      { opacity: 1, scale: '1.08', translate: '0 -6px', offset: 0.5 },
      { opacity: 0, scale: '1.1', translate: '0 -16px' },
    ],
    { easing, duration: duration + 120, fill: 'forwards' },
  ).finished
  await wait(500)
  for (const a of n.getAnimations()) a.cancel()
  slapIn(n)
  delete n.dataset.busy
}

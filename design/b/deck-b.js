/**
 * B안 deck: paper cards with tape, and the expression stickers that ride on them. Gesture
 * physics are the shared createDeck(); this file only decides how cards look and what the
 * stickers do around a decision.
 */
import { createDeck, DECISION } from '../shared/deck.js'
import { byId, deckOrder, reasons, totals, uploads } from '../shared/data.js'
import { avatar, expression, tape, tilt, AVATAR } from './stickers.js'
import {
  SP,
  STATIC,
  Spring,
  clamp,
  fadeIn,
  lerp,
  pop,
  reducedMotion,
  slapIn,
  springAnimate,
  springEasing,
  unit,
  wait,
} from './motion.js'

const KIND = { right: 'keep', left: 'unsub', up: 'later' }
const STAMP_ROT = { keep: -6, unsub: 6, later: -3 }
const STAMP_SIZE = 132
const GROUP = { never: '본 적 없음', stale: '오래 안 봄', rare: '뜸함', frequent: '자주 봄' }
const REC = { unsub: '구독 취소 추천', keep: '유지 추천', hold: '판단 보류' }
export const TAPE_FOR_TONE = ['sky', 'butter', 'peach', 'lilac', 'cyan', 'pink', 'sage', 'grey']
const DECK_SPRINGS = { back: SP.back, fly: SP.fly, rise: SP.rise, lift: SP.peel }

const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}

/** Two reasons per card: data.js first, the rest worded like assess.ts from the numbers. */
function reasonsFor(ch) {
  const out = [...(reasons[ch.id] ?? [])]
  const derived =
    ch.group === 'frequent'
      ? [`지난 90일 ${ch.w90}회 시청`, `채널 최근 영상 6개 중 ${ch.recentWatched}개를 봤어요`]
      : ch.group === 'rare'
        ? [
            ch.w365 ? `지난 1년 시청 ${ch.w365}회뿐` : '지난 1년 동안 본 영상이 없어요',
            `마지막 시청 ${ch.last}`,
          ]
        : ch.group === 'stale'
          ? [`마지막 시청 ${ch.last}`, '채널 최근 영상 6개 중 본 영상이 없어요']
          : ['시청 기록에 이 채널 영상이 없어요', '채널 최근 영상 6개 중 본 영상이 없어요']
  for (const r of derived) if (out.length < 2 && !out.includes(r)) out.push(r)
  return out.slice(0, 2)
}

/** Recent uploads: data.js has them for the lead card; others reuse its durations. */
function uploadsFor(ch) {
  if (uploads[ch.id]) return uploads[ch.id]
  const base = uploads.ch1
  const k = Number(ch.id.slice(2))
  return base.map((u, i) => ({
    dur: base[(i + k) % base.length].dur,
    tone: (u.tone + ch.tone + i) % 8,
  }))
}

function stampEls(size = STAMP_SIZE) {
  return ['keep', 'unsub', 'later'].map((kind) => {
    const s = el('div', `stamp stamp-${kind}`)
    s.dataset.kind = kind
    const body = el('div', 'stamp-body')
    body.innerHTML = expression(kind, size)
    body.style.rotate = `${STAMP_ROT[kind]}deg`
    s.append(body)
    return s
  })
}

/** Big deck card (#deck). */
export function renderCard(ch) {
  const card = el('article', 'dc')
  card.setAttribute('aria-label', `${ch.name}, ${REC[ch.rec]}`)
  card.append(tape(TAPE_FOR_TONE[ch.tone], { angle: tilt(ch.id + 't', 3), cls: 'dc-tape' }))

  const head = el('header', 'dc-head')
  head.append(avatar(ch, 64))
  const id = el('div', 'dc-id')
  id.append(el('h3', 'dc-name', ch.name))
  const rec = el('p', 'dc-rec')
  rec.dataset.rec = ch.rec
  const dot = el('i', `dot ${ch.rec === 'unsub' ? 'd-unsub' : ch.rec === 'keep' ? 'd-keep' : ''}`)
  dot.dataset.rec = ch.rec
  rec.append(dot, document.createTextNode(REC[ch.rec]))
  id.append(rec, el('p', 'dc-meta', `${GROUP[ch.group]} · ${ch.handle} · ${ch.subs}`))
  head.append(id)
  card.append(head)

  const stats = el('div', 'dc-stats')
  const lastBad = ch.group === 'stale' || ch.group === 'never'
  const tiles = [
    ['지난 90일', `${ch.w90}회`, ch.w90 === 0],
    ['지난 1년', `${ch.w365}회`, ch.w365 === 0],
    ['마지막 시청', ch.last, lastBad],
    ['최근 영상', `${ch.recentWatched}/6 시청`, ch.recentWatched === 0],
  ]
  for (const [label, value, bad] of tiles) {
    const t = el('div', 'dc-stat')
    t.append(el('p', 'dc-stat-label', label), el('p', `dc-stat-val${bad ? ' is-bad' : ''}`, value))
    stats.append(t)
  }
  card.append(stats)

  const chart = el('section', 'dc-chart')
  chart.append(el('p', 'dc-cap', '월별 시청'))
  const bars = el('div', 'bars')
  bars.setAttribute('aria-hidden', 'true')
  // Scaled per card (with a floor) so a quiet channel's few views still read as bars.
  const top = Math.max(8, ...ch.months)
  ch.months.forEach((v) => {
    const b = el('i', v ? '' : 'zero')
    if (v) b.style.height = `${Math.max(14, (v / top) * 100)}%`
    bars.append(b)
  })
  const years = el('div', 'years')
  years.setAttribute('aria-hidden', 'true')
  for (const [i, label] of [
    [1, "'24"],
    [13, "'25"],
    [25, "'26"],
  ]) {
    const y = el('span', '', label)
    y.style.left = `calc(${(i / 35) * 100}% - 3px)`
    years.append(y)
  }
  chart.append(bars, years)
  card.append(chart)

  const why = el('ul', 'dc-reasons')
  for (const r of reasonsFor(ch)) {
    const li = el('li')
    li.append(
      el('i', `dot ${ch.rec === 'keep' ? 'd-keep' : ch.rec === 'unsub' ? 'd-unsub' : 'd-sift'}`),
      document.createTextNode(r),
    )
    why.append(li)
  }
  card.append(why)

  const ups = el('section', 'dc-ups')
  ups.append(el('p', 'dc-cap', '최근 업로드'))
  const thumbs = el('div', 'thumbs')
  for (const u of uploadsFor(ch)) {
    const cell = el('div')
    const th = el('div', 'thumb')
    th.style.setProperty('--bg', AVATAR[u.tone % 8])
    cell.append(th, el('span', 'thumb-dur', u.dur))
    thumbs.append(cell)
  }
  ups.append(thumbs)
  card.append(ups)
  card.append(...stampEls())
  return card
}

/** Small card for the welcome demo. */
function renderMini(ch) {
  const card = el('article', 'mini-card')
  card.setAttribute('aria-label', `${ch.name}, ${REC[ch.rec]}`)
  card.append(tape('mint', { angle: tilt(ch.id + 'w', 3), cls: 'dc-tape' }))
  const head = el('header', 'mc-head')
  head.append(avatar(ch, 56))
  const id = el('div', 'dc-id')
  id.append(el('h3', 'mc-name', ch.name))
  const rec = el('p', 'dc-rec')
  rec.dataset.rec = ch.rec
  const dot = el('i', `dot ${ch.rec === 'unsub' ? 'd-unsub' : ch.rec === 'keep' ? 'd-keep' : ''}`)
  dot.dataset.rec = ch.rec
  rec.append(dot, document.createTextNode(REC[ch.rec]))
  id.append(rec)
  head.append(id)
  const stat = el('div', 'mc-stat')
  stat.append(
    el('p', 'dc-stat-label', '1년 시청'),
    el('p', `mc-stat-val${ch.demoW365 === 0 ? ' t-unsub' : ''}`, `${ch.demoW365}회`),
  )
  card.append(head, stat, ...stampEls(MINI_STAMP))
  return card
}
const MINI_STAMP = 112

/* ---------- stamp controller (per card) ---------- */

function stamps(card) {
  if (card._st) return card._st
  const st = { mode: 'drag', by: {} }
  for (const s of card.querySelectorAll('.stamp')) {
    const kind = s.dataset.kind
    const body = s.querySelector('.stamp-body')
    const shade = s.querySelector('.xs-lift')
    const lift = new Spring(0, SP.peel, 0.001)
    const slap = new Spring(1, SP.slap, 0.001)
    const apply = () => {
      const l = lift.value
      body.style.rotate = `${STAMP_ROT[kind] + 4 * l}deg`
      body.style.scale = String((1 + 0.08 * l) * slap.value)
      shade.style.opacity = String(clamp(Math.max(l, (slap.value - 1) / 0.25), 0, 1) * 0.34)
    }
    lift.onChange(apply)
    slap.onChange(apply)
    st.by[kind] = { s, body, lift, slap, apply }
  }
  card._st = st
  return st
}

function showByProgress(card, dir, progress) {
  const st = stamps(card)
  for (const kind of ['keep', 'unsub', 'later']) {
    const p = KIND[dir] === kind ? clamp(progress, 0, 1) : 0
    const x = st.by[kind]
    x.s.style.opacity = String(p)
    x.s.style.scale = String(0.8 + 0.2 * p)
  }
}

function onDrag({ dir, progress, card, phase }) {
  const st = stamps(card)
  if (phase === 'drag' && st.mode === 'undo') {
    // The user grabbed a card that was still coming back: the stuck sticker goes away now.
    st.mode = 'drag'
    for (const x of Object.values(st.by)) x.lift.set(0)
  }
  if (phase === 'fly' || st.mode !== 'drag') return
  showByProgress(card, dir, progress)
}

function onArm(dir, card) {
  const st = stamps(card)
  if (st.mode !== 'drag') return
  for (const [kind, x] of Object.entries(st.by))
    x.lift.to(dir && KIND[dir] === kind ? 1 : 0, { params: SP.peel })
}

/** Stick the sticker for `dir` onto the leaving card: 1.25 → 1 with slap, shadow shrinking. */
function slapOnto(card, dir) {
  const st = stamps(card)
  st.mode = 'stuck'
  const kind = KIND[dir]
  for (const [k, x] of Object.entries(st.by)) {
    if (k === kind) continue
    x.s.style.opacity = '0'
  }
  const x = st.by[kind]
  const wasHidden = Number(x.s.style.opacity || 0) < 0.5
  x.s.style.opacity = '1'
  x.s.style.scale = '1'
  if (reducedMotion()) {
    if (wasHidden) x.s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
    x.lift.set(0)
    x.slap.set(1)
    return
  }
  x.lift.to(0, { params: SP.slap })
  x.slap.set(1.25)
  x.slap.to(1, { params: SP.slap })
}

/** Undo: the card comes back wearing its sticker, which peels up and away. */
async function peelOff(card, dir) {
  const st = stamps(card)
  st.mode = 'undo'
  const kind = KIND[dir]
  const x = st.by[kind]
  x.s.style.opacity = '1'
  x.s.style.scale = '1'
  x.apply()
  if (reducedMotion()) {
    await x.s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' })
      .finished
  } else {
    await wait(200)
    if (st.mode !== 'undo') return
    await x.lift.to(1, { params: SP.peel })
    if (st.mode !== 'undo') return
    const { easing, duration } = springEasing(SP.peel)
    await x.s.animate(
      [
        { opacity: 1, translate: '0 0' },
        { opacity: 0, translate: '0 -18px' },
      ],
      { easing, duration: duration + 60, fill: 'forwards' },
    ).finished
  }
  if (st.mode !== 'undo') return
  for (const a of x.s.getAnimations()) a.cancel()
  x.s.style.opacity = '0'
  x.lift.set(0)
  st.mode = 'drag'
}

const pose = (d) => ({ scale: 1 - d * 0.05, y: d * 26, opacity: d < 3 ? 1 : 0 })

/* ---------- main deck (#deck) ---------- */

export function setupDeck(screen) {
  const deckEl = screen.querySelector('[data-deck]')
  const empty = screen.querySelector('[data-deck-empty]')
  const doneEl = screen.querySelector('[data-bind="done"]')
  const bar = screen.querySelector('.progress')
  const tapeEl = screen.querySelector('[data-progress]')
  const tallyEls = {
    keep: screen.querySelector('[data-tally="keep"]'),
    unsub: screen.querySelector('[data-tally="unsub"]'),
    skip: screen.querySelector('[data-tally="skip"]'),
  }
  empty.querySelector('[data-empty-sticker]').innerHTML = expression('later', 104)
  const counts = { keep: totals.keep, unsub: totals.unsub, skip: totals.skip }
  let done = totals.decided

  const progress = new Spring(done / totals.subs, SP.slide, 0.0005)
  progress.onChange((p) => (tapeEl.style.translate = `${(p - 1) * 100}% 0`))
  tapeEl.style.translate = `${(done / totals.subs - 1) * 100}% 0`

  const paint = () => {
    doneEl.textContent = String(done)
    bar.setAttribute('aria-valuenow', String(done))
    for (const [k, n] of Object.entries(counts))
      tallyEls[k].querySelector('[data-n]').textContent = String(n)
  }
  const count = (dir, delta) => {
    const k = DECISION[dir]
    counts[k] += delta
    done += delta
    paint()
    progress.to(done / totals.subs, { params: SP.slide })
    if (delta > 0) pop(tallyEls[k].querySelector('.mini'))
  }

  const deck = createDeck(deckEl, {
    items: deckOrder,
    render: renderCard,
    depth: 4,
    pose,
    springs: DECK_SPRINGS,
    onDrag,
    onArm: (dir, card) => onArm(dir, card),
    onDecide: (dir, item, card) => {
      slapOnto(card, dir)
      count(dir, +1)
    },
    onUndo: (item, dir, card) => {
      empty.hidden = true
      deckEl.hidden = false
      void peelOff(card, dir)
      count(dir, -1)
    },
    onEmpty: () => {
      setTimeout(() => {
        if (deck.index < deckOrder.length) return
        empty.hidden = false
        if (!STATIC) {
          slapIn(empty.querySelector('.xs'))
          fadeIn(empty.querySelector('p'))
          fadeIn(empty.querySelector('button'), 60)
        }
      }, 260)
    },
  })

  const reset = () => {
    deck.reset()
    Object.assign(counts, { keep: totals.keep, unsub: totals.unsub, skip: totals.skip })
    done = totals.decided
    empty.hidden = true
    progress.set(done / totals.subs)
    paint()
  }
  empty.querySelector('[data-deck-reset]').addEventListener('click', reset)

  for (const b of screen.querySelectorAll('[data-act]')) {
    b.addEventListener('click', () => {
      const a = b.dataset.act
      if (a === 'undo') void deck.undo()
      else deck.swipe(a)
    })
  }
  // Keys work anywhere in the screen, not only when the deck itself has focus.
  screen.addEventListener('keydown', (e) => {
    if (deckEl.contains(e.target)) return
    const map = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up' }
    if (map[e.key]) {
      e.preventDefault()
      deck.swipe(map[e.key])
    } else if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault()
      void deck.undo()
    }
  })
  paint()

  unit(screen, { reset })
  return deck
}

/* ---------- welcome demo (#welcome) ---------- */

const DEMO = [
  { ...byId.ch0, demoW365: byId.ch0.w365 },
  { ...byId.ch1, demoW365: 0 },
  { ...byId.ch2, demoW365: 2 },
]
const PAGE_STICKERS = [
  { kind: 'later', size: 76, x: 12, y: 4, r: -5 },
  { kind: 'unsub', size: 88, x: 4, y: 164, r: -4 },
  { kind: 'keep', size: 86, x: 298, y: 70, r: 6 },
]

function cardRotation(card) {
  const m = /rotate\(([-\d.e]+)deg\)/.exec(card.style.transform)
  return m ? Number(m[1]) : 0
}
const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

export function setupWelcome(screen) {
  const stage = screen.querySelector('[data-demo]')
  const page = stage.querySelector('[data-demo-page]')
  const deckEl = stage.querySelector('[data-demo-deck]')
  const flyLayer = el('div', 'fly-layer')
  screen.append(flyLayer)

  const onPage = {}
  for (const p of PAGE_STICKERS) {
    const wrap = el('span', 'page-xs')
    wrap.innerHTML = expression(p.kind, p.size)
    Object.assign(wrap.style, { left: `${p.x}px`, top: `${p.y}px`, rotate: `${p.r}deg` })
    wrap.dataset.enter = 'slap'
    page.append(wrap)
    onPage[p.kind] = { wrap, ...p }
  }

  let auto = false
  let playing = false
  let playGen = 0
  const deck = createDeck(deckEl, {
    items: DEMO,
    render: renderMini,
    depth: 3,
    pose: (d) => ({ scale: 1 - d * 0.05, y: d * 16, opacity: d < 2 ? 1 : 0 }),
    springs: DECK_SPRINGS,
    onDrag: (e) => {
      if (!auto) onDrag(e)
    },
    onArm: (dir, card) => {
      if (!auto) onArm(dir, card)
    },
    onDecide: (dir, item, card) => {
      if (!auto) slapOnto(card, dir)
    },
    onTap: () => void play(),
    onEmpty: () => {
      setTimeout(() => {
        if (playing) return
        deck.reset()
        enterCards()
      }, 700)
    },
  })

  function enterCards() {
    if (STATIC) return
    deckEl.querySelectorAll('.deck-card').forEach((c, i) => {
      springAnimate(
        c,
        [
          { opacity: 0, translate: '0 24px' },
          { opacity: 1, translate: '0 0' },
        ],
        SP.rise,
        { delay: 40 * i, fill: 'backwards' },
      )
    })
  }

  /** The page sticker peels off, flies onto the card (which is still moving) and slaps down. */
  async function stickerToCard(kind, card) {
    const src = onPage[kind]
    const target = card.querySelector(`.stamp-${kind}`)
    const st = stamps(card)
    st.mode = 'stuck'
    const screenRect = () => screen.getBoundingClientRect()
    const from = center(src.wrap.getBoundingClientRect())
    const size = MINI_STAMP
    const clone = el('span', 'page-xs')
    clone.innerHTML = expression(kind, size)
    clone.style.position = 'absolute'
    clone.style.left = '0'
    clone.style.top = '0'
    flyLayer.append(clone)
    const shade = clone.querySelector('.xs-lift')
    const k0 = src.size / size
    const place = (x, y, rot, sc, lift) => {
      const sr = screenRect()
      clone.style.translate = `${x - sr.left - size / 2}px ${y - sr.top - (size * 104) / 240}px`
      clone.style.rotate = `${rot}deg`
      clone.style.scale = String(sc)
      shade.style.opacity = String(lift * 0.34)
    }
    src.wrap.style.opacity = '0'
    if (reducedMotion()) {
      clone.remove()
      slapOnto(card, kind === 'keep' ? 'right' : 'left')
      return
    }
    // 1. peel: lift in place
    const peel = new Spring(0, SP.peel, 0.001)
    peel.onChange((l) => place(from.x, from.y, src.r + 4 * l, k0 * (1 + 0.08 * l), l))
    place(from.x, from.y, src.r, k0, 0)
    await peel.to(1)
    // 2. fly to wherever the card's sticker spot is right now
    const t = new Spring(0, SP.fly, 0.001)
    t.onChange((v) => {
      const to = center(target.getBoundingClientRect())
      const rot = cardRotation(card) + STAMP_ROT[kind]
      place(
        lerp(from.x, to.x, v),
        lerp(from.y, to.y, v),
        lerp(src.r + 4, rot, v),
        lerp(k0 * 1.08, 1.25, v),
        1,
      )
    })
    await t.to(1)
    clone.remove()
    // 3. slap
    const x = st.by[kind]
    x.s.style.opacity = '1'
    x.s.style.scale = '1'
    x.slap.set(1.25)
    x.slap.to(1, { params: SP.slap })
  }

  async function backOnPage(kind) {
    const src = onPage[kind]
    await wait(380)
    src.wrap.style.opacity = '1'
    slapIn(src.wrap)
  }

  async function play() {
    if (playing || STATIC) return
    const gen = ++playGen
    const live = () => gen === playGen
    playing = true
    auto = true
    if (deck.index > 0) {
      deck.reset()
      enterCards()
      await wait(500)
    }
    for (const dir of ['right', 'left', 'right']) {
      if (!live()) return
      // The card still flying out keeps aria-hidden="false"; the stack's top card is the one
      // that takes pointer events.
      const card = [...deckEl.querySelectorAll('.deck-card')].find(
        (c) => c.style.pointerEvents === 'auto',
      )
      if (!card) break
      const kind = KIND[dir]
      const lean = deck.nudge(dir, { hold: 820 })
      await wait(140)
      if (!live()) return
      await stickerToCard(kind, card)
      await lean
      if (!live()) return
      void backOnPage(kind)
      await wait(560)
    }
    if (!live()) return
    auto = false
    playing = false
    await wait(900)
    if (live() && deck.index >= DEMO.length) {
      deck.reset()
      enterCards()
    }
  }

  unit(screen, {
    reset: () => {
      playGen++
      auto = false
      playing = false
      deck.reset()
      for (const p of Object.values(onPage)) p.wrap.style.opacity = '1'
      flyLayer.replaceChildren()
    },
    enter: () => {
      enterCards()
      setTimeout(() => void play(), 900)
    },
  })
  return { deck, play }
}

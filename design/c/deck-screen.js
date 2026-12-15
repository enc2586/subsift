/**
 * C안 card deck. createDeck() owns the gesture; this file draws the card and what happens
 * around a decision: the colour band on the card edge, the swelling bin, the mini block that
 * pops out of the card and drops into the bin, the bin counts and the 40-cell progress.
 */
import { createDeck } from '../shared/deck.js'
import { deckOrder, reasons, totals, uploads } from '../shared/data.js'
import { reducedMotion, springAnimate } from '../shared/spring.js'
import {
  AVATAR,
  Odometer,
  SP,
  WAVE_STEP,
  eyeBlock,
  h,
  pop,
  sinkInto,
  squash,
  throwBlock,
} from './blocks.js'
import { icon } from './icons.js'
import { avatar, bands, entrance, paintBands, rel, swellable, thumpBand } from './screens.js'

const GROUP = { never: '본 적 없음', stale: '오래 안 봄', rare: '뜸함', frequent: '자주 봄' }
const REC = { unsub: '구독 취소 추천', keep: '유지 추천', hold: '판단 보류' }
const DECISION = { right: 'keep', left: 'unsub', up: 'skip' }
/* The six cards already decided before the mock starts (3 keep, 3 unsub). */
const BEFORE = ['unsub', 'keep', 'keep', 'unsub', 'keep', 'unsub']

function reasonsFor(c) {
  if (reasons[c.id]) return reasons[c.id]
  if (c.group === 'never') return ['시청 기록에 이 채널 영상이 없어요']
  if (c.group === 'stale')
    return [`마지막 시청 ${c.last}`, '채널 최근 영상 6개 중 본 영상이 없어요']
  if (c.group === 'rare') return [`지난 1년 시청 ${c.w365}회뿐`, `마지막 시청 ${c.last}`]
  return [`지난 90일 ${c.w90}회 시청`, `채널 최근 영상 6개 중 ${c.recentWatched}개 시청`]
}

/* Only ch1 has uploads in data.js; other cards reuse those slots, rotated per channel. */
function uploadsFor(c, i) {
  if (uploads[c.id]) return uploads[c.id]
  const base = uploads.ch1
  return base.map((u, k) => ({ dur: base[(k + i) % base.length].dur, tone: (u.tone + i) % 8 }))
}

/** "2년 전" → big "2" + small "년 전"; words like "어제" stay whole. */
function lastValue(last) {
  const m = /^(\d+)(.*)$/.exec(last)
  return m ? [m[1], h('small', m[2].trim() ? m[2] : '')] : [last]
}

function stat(label, value, bad) {
  return h('div.dc-stat', h('p.t-small', label), h(`p.dc-val${bad ? '.bad' : ''}`, ...value))
}

function card(c) {
  const i = deckOrder.indexOf(c)
  const bad = c.rec === 'unsub'
  const max = Math.max(1, ...c.months)
  const recColor = { unsub: 'var(--tomato)', keep: 'var(--mint)', hold: 'var(--sun)' }[c.rec]
  return h(
    'article.dcard',
    { 'aria-label': `${c.name}, ${REC[c.rec]}` },
    bands(),
    h('i.dcard-veil'),
    h(
      'header.dc-head',
      avatar(c, 64),
      h(
        'div.dc-id',
        h('h3.dc-name', c.name),
        h(`p.rec.rec-${c.rec}`, REC[c.rec]),
        h('p.dc-meta', h('span', GROUP[c.group]), h('span.dc-handle', c.handle), h('span', c.subs)),
      ),
    ),
    h(
      'div.dc-stats',
      stat('지난 90일', [String(c.w90), h('small', '회')], false),
      stat('지난 1년', [String(c.w365), h('small', '회')], false),
      stat('마지막 시청', lastValue(c.last), bad),
      stat('최근 영상', [`${c.recentWatched}/6`, h('small', '시청')], bad),
    ),
    h(
      'figure',
      { role: 'img', 'aria-label': '월별 시청, 지난 36개월' },
      h(
        'div.dc-chart',
        c.months.map((v) =>
          v ? h('i', { style: { height: `${Math.max(16, (v / max) * 100)}%` } }) : h('i.zero'),
        ),
      ),
      h(
        'div.dc-years',
        { 'aria-hidden': 'true' },
        [
          [1, "'24"],
          [13, "'25"],
          [25, "'26"],
        ].map(([col, y]) => h('span', { style: { gridColumn: `${col + 1} / span 6` } }, y)),
      ),
    ),
    h(
      'ul.dc-reasons',
      { style: { '--rc': recColor } },
      reasonsFor(c).map((r) => h('li', r)),
    ),
    h(
      'section.dc-ups',
      h('p.t-small.muted', '최근 업로드'),
      h(
        'div.dc-ups-grid',
        uploadsFor(c, i).map((u) =>
          h('div', h('div.thumb', { style: { '--tone': AVATAR[u.tone] } }), h('p.t-small', u.dur)),
        ),
      ),
    ),
  )
}

export function buildDeck(screen, ctx) {
  const { fx } = ctx
  const counts = { keep: totals.keep, unsub: totals.unsub, skip: totals.skip }
  let decided = totals.decided
  const odo = {
    decided: new Odometer(decided),
    keep: new Odometer(counts.keep),
    unsub: new Odometer(counts.unsub),
    skip: new Odometer(counts.skip),
  }

  const cells = Array.from({ length: totals.subs }, (_, i) =>
    h('i.cell', BEFORE[i] ? { 'data-d': BEFORE[i] } : {}),
  )
  const cellRow = h(
    'div.cells',
    { role: 'img', 'aria-label': `${totals.subs}장 중 ${decided}장 결정` },
    cells,
  )
  const cellsWrap = h('div.cells-wrap', cellRow)

  const hud = h(
    'div.hud',
    h('button.icon-btn.press', { type: 'button', 'aria-label': '홈' }, icon('home', 24)),
    h('p.hud-count', h('span', odo.decided.el), h('span.of', `/ ${totals.subs}`)),
    h('button.icon-btn.press', { type: 'button', 'aria-label': '설정' }, icon('settings', 24)),
  )

  const stack = h('div.deck-stack', {
    'aria-label': '카드 덱. ← 구독 취소, → 유지, ↑ 나중에, Z 되돌리기',
  })
  const empty = h(
    'div.deck-empty',
    { hidden: true },
    eyeBlock({ size: 64, color: 'var(--cobalt)', white: true }),
    h('p.t-sub', `시안 카드 ${deckOrder.length}장을 다 넘겼어요`),
    h('button.btn.btn-raised', { type: 'button' }, icon('replay', 22), '처음부터'),
  )
  const area = h('div.deck-area', stack, empty)

  const binBtn = (cls, label, ic, count, aria) =>
    h(
      `button.bin.${cls}`,
      { type: 'button', 'aria-label': aria },
      h('span.bin-face', icon(ic, 24), label ? h('span', label) : null),
      h('span.bin-count', count.el),
    )
  const bin = {
    left: binBtn('bin-unsub', '구독 취소', 'x', odo.unsub, '구독 취소'),
    undo: h(
      'button.bin.bin-sq.bin-undo',
      { type: 'button', 'aria-label': '되돌리기' },
      h('span.bin-face', icon('undo', 24)),
    ),
    up: binBtn('bin-sq.bin-later', '', 'clock', odo.skip, '나중에'),
    right: binBtn('bin-keep', '유지', 'check', odo.keep, '유지'),
  }
  const swell = { left: swellable(bin.left), right: swellable(bin.right), up: swellable(bin.up) }
  const bar = h('div.deck-bar', bin.left, bin.undo, bin.up, bin.right)

  screen.append(h('div.deck-screen', hud, cellsWrap, area, bar))

  /* Decision log: counts change when the block lands, so in-flight blocks can be undone. */
  const log = []

  function land(dir, rec) {
    rec.flight = null
    const k = DECISION[dir]
    counts[k]++
    decided++
    void odo[k].set(counts[k])
    void odo.decided.set(decided)
    const cell = cells[decided - 1]
    if (cell) {
      cell.dataset.d = k
      pop(cell, { from: 'scale(1, 1.8)' })
    }
    cellRow.setAttribute('aria-label', `${totals.subs}장 중 ${decided}장 결정`)
    squash(bin[dir].querySelector('.bin-face'), { amount: 'bin' })
    milestone()
  }

  function unland(dir) {
    const k = DECISION[dir]
    counts[k]--
    decided--
    void odo[k].set(counts[k])
    void odo.decided.set(decided)
    const cell = cells[decided]
    if (cell) delete cell.dataset.d
    cellRow.setAttribute('aria-label', `${totals.subs}장 중 ${decided}장 결정`)
  }

  let toast = null
  function milestone() {
    const half = totals.subs / 2
    const text =
      decided === half ? '반 왔어요' : decided === totals.subs - 1 ? '마지막 한 장' : null
    if (!text) return
    if (decided === half)
      cells.forEach((c, i) => pop(c, { from: 'scale(1, 1.8)', delay: i * WAVE_STEP }))
    showToast(cellsWrap, text)
  }
  function showToast(host, text) {
    toast?.remove()
    toast = h('p.toast', { role: 'status' }, text)
    host.append(toast)
    springAnimate(
      toast,
      [
        { opacity: 0, transform: 'translateY(-6px)' },
        { opacity: 1, transform: 'none' },
      ],
      SP.sheet,
    )
    const t = toast
    setTimeout(() => {
      t.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 200,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
        fill: 'forwards',
      }).finished.then(() => t.remove())
    }, 1600)
  }

  const deck = createDeck(stack, {
    items: deckOrder,
    render: card,
    // A tall card hides the default 14px offset behind its own scale; 22px leaves a 10px edge
    // of the next card showing so the stack reads as a stack.
    pose: (d) => ({ scale: 1 - d * 0.04, y: d * 22, opacity: d < 2 ? 1 : 0 }),
    springs: { back: SP.back, fly: SP.fly, rise: SP.rise, lift: SP.press },
    onDrag({ dir, progress, card: node, phase }) {
      paintBands(node, dir, progress, phase)
      if (phase === 'fly' || phase === 'idle') return
      for (const k of ['left', 'right', 'up']) swell[k].follow(k === dir ? progress : 0)
    },
    onArm: (dir, node) => thumpBand(node, dir),
    onDecide(dir, item, node) {
      for (const k of ['left', 'right', 'up']) swell[k].release()
      const rec = { dir, item, flight: null }
      log.push(rec)
      const face = bin[dir].querySelector('.bin-face')
      const from = rel(fx, node)
      const to = rel(fx, face, 0.5, 0.2)
      rec.flight = throwBlock(fx, {
        from,
        to,
        size: 28,
        color: AVATAR[item.tone],
        lift: 48,
        onLand(el) {
          sinkInto(el)
          land(dir, rec)
        },
      })
    },
    onUndo(item, dir, node) {
      empty.hidden = true
      // A card demoted mid-return keeps whatever band it had; clear the cards behind.
      for (const n of stack.querySelectorAll('.deck-card'))
        if (n !== node) paintBands(n, null, 0, 'settle')
      const rec = log.pop()
      if (!rec) return
      if (rec.flight) {
        // Still in the air: take it back before it lands.
        rec.flight.cancel()
        return
      }
      unland(dir)
      const face = bin[dir].querySelector('.bin-face')
      squash(face, { amount: 'bin' })
      const f = throwBlock(fx, {
        from: rel(fx, face, 0.5, 0.2),
        to: rel(fx, stack, 0.5, 0.45),
        size: 28,
        color: AVATAR[item.tone],
        lift: 20,
        onLand(el) {
          el.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: reducedMotion() ? 150 : 120,
            fill: 'forwards',
          }).finished.then(() => el.remove())
        },
      })
      void f
    },
    onEmpty() {
      empty.hidden = false
      springAnimate(empty, [{ opacity: 0 }, { opacity: 1 }], SP.sheet)
    },
  })

  bin.left.addEventListener('click', () => deck.swipe('left'))
  bin.right.addEventListener('click', () => deck.swipe('right'))
  bin.up.addEventListener('click', () => deck.swipe('up'))
  bin.undo.addEventListener('click', () => void deck.undo())
  empty.querySelector('button').addEventListener('click', reset)

  function reset() {
    for (const r of log) r.flight?.cancel()
    log.length = 0
    Object.assign(counts, { keep: totals.keep, unsub: totals.unsub, skip: totals.skip })
    decided = totals.decided
    for (const k of ['keep', 'unsub', 'skip']) void odo[k].set(counts[k], { animate: false })
    void odo.decided.set(decided, { animate: false })
    cells.forEach((c, i) => {
      if (BEFORE[i]) c.dataset.d = BEFORE[i]
      else delete c.dataset.d
    })
    empty.hidden = true
    deck.reset()
  }

  const ent = entrance([hud, cellsWrap, area, bar])
  return {
    deck,
    showToast: (text) => showToast(cellsWrap, text),
    prepare() {
      reset()
      ent.prepare()
    },
    enter() {
      ent.play()
    },
  }
}

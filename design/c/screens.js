/**
 * C안 screens except the deck: welcome, home, plan, result, insights. Each builder fills its
 * `.screen` and returns { prepare(), enter() }: prepare() puts the entrance start state in
 * place, enter() plays it. In static mode builders render the final state and do nothing else.
 */
import { createDeck } from '../shared/deck.js'
import { byId, insights, plan, result } from '../shared/data.js'
import { reducedMotion, Spring, springAnimate } from '../shared/spring.js'
import {
  AVATAR,
  Odometer,
  SP,
  WAVE_STEP,
  blink,
  dropIn,
  eyeBlock,
  h,
  paintBlock,
  pop,
  settle,
  squash,
  throwBlock,
} from './blocks.js'
import { icon } from './icons.js'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const fmt = (n) => n.toLocaleString('ko-KR')

/* ---------------------------------------------------------------------------------------- */
/* Shared pieces                                                                             */

export function logo() {
  return h('span.logo', h('span.logo-mark', { 'aria-hidden': 'true' }, h('i'), h('i')), 'Subsift')
}

export function avatar(c, size) {
  return h(
    'span.av',
    { 'aria-hidden': 'true', style: { '--tone': AVATAR[c.tone], '--a': `${size}px` } },
    c.initial,
  )
}

export function backButton(ctx, label = '홈') {
  return h(
    'button.back.press',
    { type: 'button', onclick: () => ctx.onBack?.() },
    icon('chevron-left', 24),
    label,
  )
}

/** Point relative to the frame's effects layer. */
export function rel(fx, el, ax = 0.5, ay = 0.5) {
  const a = fx.getBoundingClientRect()
  const b = el.getBoundingClientRect()
  return { x: b.left - a.left + b.width * ax, y: b.top - a.top + b.height * ay }
}

/** Entrance: up to six groups fade in from the top, 40ms apart. */
export function entrance(groups) {
  const list = groups.filter(Boolean).slice(0, 6)
  return {
    prepare() {
      for (const g of list) {
        g.getAnimations().forEach((a) => a.cancel())
        g.style.opacity = '0'
      }
    },
    play() {
      list.forEach((g, i) => {
        g.style.opacity = ''
        springAnimate(g, [{ opacity: 0 }, { opacity: 1 }], SP.sheet, {
          delay: i * 40,
          fill: 'backwards',
        })
      })
    },
  }
}

/** A bin-like element that swells 1 → 1.06 with drag progress and eases back with `press`. */
export function swellable(el) {
  const s = new Spring(1, SP.press, 0.0005)
  s.onChange((v) => (el.style.transform = v === 1 ? '' : `scale(${v})`))
  return {
    follow(p) {
      s.set(1 + 0.06 * Math.min(1, Math.max(0, p)))
    },
    release() {
      if (s.value !== 1) s.to(1, { params: SP.press })
    },
  }
}

/** Decision colour bands on a card edge, filled by drag progress. */
export function bands() {
  return [h('i.band.band-l'), h('i.band.band-r'), h('i.band.band-t')]
}

const BAND = 12
const bandState = new WeakMap()

/**
 * How far the leading edge (measured at its midpoint, rotation included) sits outside the phone
 * frame. On a 390px phone the leading edge leaves the frame long before the commit line, so the
 * band grows inward by that much and its visible 12px stays flush with the frame edge.
 */
function overhang(card, dir) {
  const frame = card.closest('.phone-frame')
  if (!frame || !dir) return 0
  const fr = frame.getBoundingClientRect()
  const cr = card.getBoundingClientRect()
  const m = /rotate\((-?[\d.e-]+)deg\)/.exec(card.style.transform)
  const th = ((m ? +m[1] : 0) * Math.PI) / 180
  const cx = (cr.left + cr.right) / 2
  const cy = (cr.top + cr.bottom) / 2
  const hw = (card.offsetWidth / 2) * Math.cos(th)
  const hh = (card.offsetHeight / 2) * Math.cos(th)
  const over =
    dir === 'right' ? cx + hw - fr.right : dir === 'left' ? fr.left - (cx - hw) : fr.top - (cy - hh)
  return Math.max(0, over)
}

function drawBands(card, st) {
  const [l, r, t] = card.querySelectorAll(':scope > .band')
  if (!l) return
  const w = card.offsetWidth || 1
  const ht = card.offsetHeight || 1
  const thick = BAND + (st.boost ? st.boost.value : 0) + st.inset
  const side = `scale(${thick / w}, ${st.p})`
  l.style.transform = st.dir === 'left' ? side : 'scale(0, 0)'
  r.style.transform = st.dir === 'right' ? side : 'scale(0, 0)'
  t.style.transform = st.dir === 'up' ? `scale(${st.p}, ${thick / ht})` : 'scale(0, 0)'
}

/** Fills the band on the edge the card is moving toward, by drag progress (0–1). */
export function paintBands(card, dir, progress, phase) {
  let st = bandState.get(card)
  if (!st) {
    st = { dir: null, p: 0, inset: 0, boost: null }
    bandState.set(card, st)
  }
  st.dir = dir
  st.p = Math.min(1, Math.max(0, progress))
  // While the card flies out the band stays put on the card instead of chasing the frame edge.
  if (phase !== 'fly') st.inset = st.p > 0 ? overhang(card, dir) : 0
  drawBands(card, st)
}

/** The band thickens for a moment when the drag crosses the commit line (onArm). */
export function thumpBand(card, dir) {
  const st = bandState.get(card)
  if (!dir || !st || reducedMotion()) return
  if (!st.boost) {
    st.boost = new Spring(0, SP.wave, 0.05)
    st.boost.onChange(() => drawBands(card, st))
  }
  st.boost.set(10)
  void st.boost.to(0, { params: SP.wave })
}

const REC_LABEL = { unsub: '구독 취소 추천', keep: '유지 추천', hold: '판단 보류' }

/* ---------------------------------------------------------------------------------------- */
/* 1. Welcome                                                                                */

const DEMO = [
  { ch: byId.ch0, rec: 'keep', year: byId.ch0.w365, dir: 'right' },
  { ch: byId.ch1, rec: 'unsub', year: 0, dir: 'left' },
  { ch: byId.ch2, rec: 'hold', year: 2, dir: 'right' },
]

function demoCard(d) {
  return h(
    'article.demo-card',
    bands(),
    h(
      'div.demo-head',
      avatar(d.ch, 48),
      h('div', h('p.t-sub', d.ch.name), h(`p.rec.rec-${d.rec}`, REC_LABEL[d.rec])),
    ),
    h(
      'div',
      h('p.t-small.muted', '1년 시청'),
      h('p.demo-num', h('b.num', String(d.year)), h('span', '회')),
    ),
  )
}

export function buildWelcome(screen, ctx) {
  const { fx } = ctx
  const pile = { left: h('div.wbin-pile'), right: h('div.wbin-pile') }
  const bin = {
    left: h('div.wbin.wbin-unsub', h('p.wbin-label', icon('x', 20), '구독 취소'), pile.left),
    right: h('div.wbin.wbin-keep', h('p.wbin-label', icon('check', 20), '유지'), pile.right),
  }
  const swell = { left: swellable(bin.left), right: swellable(bin.right) }
  const stack = h('div.demo-deck', {
    'aria-label': '데모 카드. 누르면 다시 시연해요',
    role: 'group',
  })

  const top = h(
    'div.topbar',
    logo(),
    h('button.lang.press', { type: 'button' }, icon('globe', 20), '한국어'),
  )
  const copy = h(
    'div.w-copy',
    h('h1.t-hero', '안 보는 구독, 넘겨서 정리해요'),
    h('p.t-body', '시청 기록으로 채널마다 얼마나 봤는지 알려 드려요.'),
  )
  const stage = h(
    'div.w-stage',
    stack,
    h(
      'p.w-hint',
      h('span', icon('arrow-left', 20), '구독 취소'),
      h('span', '유지', icon('arrow-right', 20)),
    ),
  )
  const binRow = h('div.w-bins', bin.left, bin.right)
  const foot = h(
    'div.w-foot',
    h('p.lockline', icon('lock', 18), '시청 기록은 이 기기에서만 열어요'),
    h('button.btn.btn-white.btn-block', { type: 'button' }, '시작하기'),
    h('button.btn.btn-text', { type: 'button' }, '파일이 이미 있어요'),
  )
  screen.append(h('div.welcome.on-cobalt', top, copy, stage, binRow, foot))

  const flights = new Set()
  function fillPiles() {
    for (const f of flights) f.cancel()
    flights.clear()
    pile.left.replaceChildren(...[0, 1].map(() => eyeBlock({ size: 28, color: '#FFFFFF' })))
    pile.right.replaceChildren(...[0, 1, 2].map(() => eyeBlock({ size: 28, color: '#FFFFFF' })))
  }
  fillPiles()

  const deck = createDeck(stack, {
    items: DEMO,
    render: demoCard,
    springs: { back: SP.back, fly: SP.fly, rise: SP.rise, lift: SP.press },
    onDrag({ dir, progress, card, phase }) {
      paintBands(card, dir, progress, phase)
      if (phase === 'fly' || phase === 'idle') return
      for (const k of ['left', 'right']) swell[k].follow(k === dir ? progress : 0)
    },
    onArm: (dir, card) => thumpBand(card, dir),
    onDecide(dir, item, card) {
      swell.left.release()
      swell.right.release()
      if (dir === 'up') return
      const real = eyeBlock({ size: 28, color: '#FFFFFF' })
      real.style.visibility = 'hidden'
      pile[dir].append(real)
      const from = rel(fx, card)
      const to = rel(fx, real)
      const f = throwBlock(fx, {
        from,
        to,
        size: 28,
        color: '#FFFFFF',
        lift: 56,
        onLand(el) {
          flights.delete(f)
          el.remove()
          real.style.visibility = ''
          squash(real)
          blink(real, 60)
          squash(bin[dir], { amount: 'bin' })
        },
      })
      flights.add(f)
    },
    onTap: () => play(),
  })
  stack.addEventListener('click', () => {
    if (deck.index >= DEMO.length) play()
  })

  let token = 0
  async function play() {
    const my = ++token
    fillPiles()
    deck.reset()
    await wait(520)
    for (const d of DEMO) {
      if (my !== token) return
      await deck.nudge(d.dir, { amount: 0.42, hold: 340 })
      await wait(820)
    }
    if (my !== token) return
    // The cards come back so the screen never rests on an empty stage; the bins keep the blocks.
    await wait(320)
    if (my !== token) return
    deck.reset()
    springAnimate(
      stack,
      [
        { opacity: 0, transform: 'translateY(16px) scale(0.97)' },
        { opacity: 1, transform: 'none' },
      ],
      SP.rise,
    )
  }

  const ent = entrance([top, copy, stage, binRow, foot])
  return {
    prepare() {
      token++
      fillPiles()
      deck.reset()
      ent.prepare()
    },
    enter() {
      ent.play()
      void play()
    },
  }
}

/* ---------------------------------------------------------------------------------------- */
/* 2. Home                                                                                   */

export function buildHome(screen, ctx) {
  const total = plan.total
  const count = new Odometer(total, { label: (v) => `${v}` })
  // Five blocks stacked like stairs in the corner: bottom row of three, two on the right.
  const STAIRS = [
    { r: 2, c: 1 },
    { r: 2, c: 2 },
    { r: 2, c: 3 },
    { r: 1, c: 2 },
    { r: 1, c: 3, sun: true },
  ]
  const stairs = h(
    'div.stairs',
    { 'aria-hidden': 'true' },
    STAIRS.map((s) => {
      const b = eyeBlock({ size: 36, color: s.sun ? 'var(--sun)' : '#FFFFFF' })
      b.style.gridRow = String(s.r)
      b.style.gridColumn = String(s.c)
      return b
    }),
  )
  const start = h('button.btn.btn-white', { type: 'button' }, '시작하기')
  const hero = h(
    'section.hero-tile.on-cobalt',
    h('h2.t-sub', '구독 정리'),
    h('p.hero-count', h('span.t-score', count.el), h('span.unit', '개 구독')),
    h('p.t-body', '진짜 보는 건 몇 개일까요?'),
    h('div.hero-foot', start, stairs),
  )
  // The whole tile opens 정리 방식; the colour grows from where it was pressed.
  hero.addEventListener('click', (e) => ctx.open?.('plan', 'var(--cobalt-field)', e, start))

  // Little bar chart: seven days, Sunday tallest (the real peak in insights) and topped by a block.
  const DAYS = [38, 52, 40, 56, 70, 58, 82]
  const art = h(
    'span.tile-art',
    { 'aria-hidden': 'true' },
    DAYS.map((n, i) =>
      h(
        `span${i === 6 ? '.peak' : ''}`,
        { style: { height: `${n}%` } },
        i === 6 ? eyeBlock({ size: 20, color: 'var(--sun)' }) : null,
      ),
    ),
  )
  const stats = h(
    'button.tile.tile-sky.press',
    { type: 'button' },
    h('span.t-sub', '내 시청 통계'),
    h('span.t-small', '언제, 뭘 많이 보는지'),
    art,
  )
  stats.addEventListener('click', (e) => ctx.open?.('insights', 'var(--sky)', e, stats))
  const compare = h(
    'div.tile.tile-sun',
    { 'aria-disabled': 'true' },
    h('span.t-sub', '다른 사람과 비교'),
    h('span.t-small.soon', icon('lock', 20), '곧 열려요'),
  )
  const tiles = h('div.tiles', stats, compare)
  const list = h(
    'nav.plist',
    { 'aria-label': '더 보기' },
    [
      ['upload', '다른 파일 불러오기'],
      ['settings', '설정'],
      ['shield', '개인정보와 이용 안내'],
    ].map(([ic, label]) =>
      h(
        'button.prow',
        { type: 'button' },
        icon(ic, 22),
        h('span', label),
        icon('chevron-right', 20),
      ),
    ),
  )
  const top = h(
    'div.topbar',
    logo(),
    h('button.icon-btn.press', { type: 'button', 'aria-label': '설정' }, icon('settings', 24)),
  )
  screen.append(top, h('div.home', hero, tiles, list))

  const ent = entrance([top, hero, tiles, list])
  const blocks = [...stairs.children]
  return {
    prepare() {
      ent.prepare()
      count.set(0, { animate: false })
      blocks.forEach((b) => {
        settle(b)
        b.style.opacity = '0'
      })
    },
    enter() {
      ent.play()
      void count.set(total, { from: 0 })
      blocks.forEach((b, i) => {
        void dropIn(b, { height: 180, delay: 220 + i * 40 })
      })
    },
  }
}

/* ---------------------------------------------------------------------------------------- */
/* 3. Plan                                                                                   */

const ACTION = {
  unsub: { color: 'var(--tomato)', white: false, label: '구독 취소' },
  sift: { color: 'var(--cobalt)', white: true, label: '직접' },
  keep: { color: 'var(--mint)', white: false, label: '유지' },
}
const PRESET_HINT = {
  rec: '애매한 채널만 넘겨 보고, 나머지는 알아서 나눠 둘게요.',
  all: '구독한 채널을 모두 한 장씩 넘겨요.',
  custom: '분류마다 어떻게 할지 골라 주세요.',
}

export function buildPlan(screen, ctx) {
  const REC = plan.groups.map((g) => g.action)
  const actions = [...REC]
  let preset = 'rec'

  const order = plan.groups.flatMap((g, gi) => g.ids.map((id) => ({ id, gi })))
  const grid = h(
    'div.pgrid',
    { role: 'img' },
    order.map((o) => {
      const a = ACTION[actions[o.gi]]
      return eyeBlock({ size: 30, color: a.color, white: a.white })
    }),
  )
  const cells = [...grid.children]

  const tally = () => {
    const t = { unsub: 0, sift: 0, keep: 0 }
    plan.groups.forEach((g, gi) => (t[actions[gi]] += g.ids.length))
    return t
  }
  let t = tally()

  const big = new Odometer(t.sift)
  const heroRest = h('span.t-sub')
  const heroLine = h('p.plan-hero-line', h('span.big', big.el), heroRest)
  const legendOdo = {
    unsub: new Odometer(t.unsub),
    sift: new Odometer(t.sift),
    keep: new Odometer(t.keep),
  }
  const legend = h(
    'div.plegend',
    h('div.lg-unsub', h('b', legendOdo.unsub.el), '구독 취소'),
    h('div.lg-sift', h('b', legendOdo.sift.el), '직접'),
    h('div.lg-keep', h('b', legendOdo.keep.el), '유지'),
  )
  const hint = h('p.plan-hint.t-body')
  const startLabel = h('span')
  const startBtn = h('button.btn.btn-primary.btn-block', { type: 'button' }, startLabel)

  const presetSeg = h(
    'div.seg',
    { role: 'group', 'aria-label': '정리 방식' },
    [
      ['rec', '추천'],
      ['all', '전부 넘기기'],
      ['custom', '직접 설정'],
    ].map(([v, label]) =>
      h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === preset) }, label),
    ),
  )
  presetSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    const v = b.dataset.v
    if (v === 'rec') apply(REC.slice())
    else if (v === 'all') apply(REC.map(() => 'sift'))
    else setPreset('custom')
  })

  const groupSegs = []
  const groupCards = plan.groups.map((g, gi) => {
    const rule = h('p.prule', { hidden: true }, g.rule)
    const info = h(
      'button.icon-btn.press',
      { type: 'button', 'aria-label': `'${g.name}' 기준 보기`, 'aria-expanded': 'false' },
      icon('info', 22),
    )
    info.addEventListener('click', () => {
      const open = rule.hidden
      rule.hidden = !open
      info.setAttribute('aria-expanded', String(open))
      if (open) springAnimate(rule, [{ opacity: 0 }, { opacity: 1 }], SP.sheet)
    })
    const seg = h(
      'div.seg.dseg',
      { role: 'group', 'aria-label': `'${g.name}' 채널을 어떻게 할까요?` },
      ['unsub', 'sift', 'keep'].map((v) =>
        h(
          'button',
          { type: 'button', 'data-v': v, 'aria-pressed': String(actions[gi] === v) },
          ACTION[v].label,
        ),
      ),
    )
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (!b || actions[gi] === b.dataset.v) return
      const next = actions.slice()
      next[gi] = b.dataset.v
      apply(next)
    })
    groupSegs.push(seg)
    const people = g.ids.map((id) => byId[id])
    const shown = people.slice(0, 8)
    return h(
      'section.pgroup',
      h('div.pg-head', h('h3.t-sub', g.name), h('span.count.num', String(g.ids.length)), info),
      rule,
      seg,
      h(
        'div.avrow',
        shown.map((c) => avatar(c, 32)),
        people.length > shown.length ? h('span.more', `+${people.length - shown.length}`) : null,
      ),
    )
  })

  function setPreset(v) {
    preset = v
    for (const b of presetSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === v))
    hint.textContent = PRESET_HINT[v]
  }

  function renderCopy(animate) {
    t = tally()
    if (t.sift === 0) {
      big.el.parentElement.hidden = true
      heroRest.textContent = '넘길 카드가 없어요'
      startLabel.textContent = '결과 보기'
    } else {
      big.el.parentElement.hidden = false
      heroRest.textContent = t.sift === plan.total ? '장을 모두 넘겨요' : '장만 넘기면 돼요'
      startLabel.textContent = `카드 ${t.sift}장 넘기기`
    }
    void big.set(t.sift, { animate })
    for (const k of ['unsub', 'sift', 'keep']) void legendOdo[k].set(t[k], { animate })
    grid.setAttribute(
      'aria-label',
      `구독 취소 ${t.unsub}개, 직접 고르기 ${t.sift}개, 유지 ${t.keep}개`,
    )
  }

  function apply(next) {
    const changed = []
    order.forEach((o, i) => {
      if (actions[o.gi] !== next[o.gi]) changed.push(i)
    })
    next.forEach((v, gi) => (actions[gi] = v))
    groupSegs.forEach((seg, gi) => {
      for (const b of seg.children)
        b.setAttribute('aria-pressed', String(b.dataset.v === actions[gi]))
    })
    const same = (arr) => arr.every((v, i) => actions[i] === v)
    setPreset(same(REC) ? 'rec' : actions.every((v) => v === 'sift') ? 'all' : 'custom')
    // Repaint the changed blocks in a wave from the top left, 25ms apart.
    changed.forEach((i, k) => {
      const a = ACTION[actions[order[i].gi]]
      const run = () => {
        paintBlock(cells[i], a.color, a.white)
        pop(cells[i])
      }
      if (reducedMotion()) run()
      else setTimeout(run, k * WAVE_STEP)
    })
    renderCopy(true)
  }

  setPreset('rec')
  renderCopy(false)

  const top = h('div.topbar', backButton(ctx))
  const head = h('div', h('h1.t-title', '어떻게 정리할까요?'), presetSeg, hint)
  const hero = h('div.plan-hero', h('p.t-small.muted', `구독 ${plan.total}개 중`), heroLine)
  const groups = h('div.pgroups', groupCards)
  const foot = h(
    'div.pfoot',
    h('p', '구독 취소로 넣은 채널은 마지막에 한 번 더 보여 드려요.'),
    startBtn,
  )
  screen.append(top, h('div.plan', head, hero, grid, legend, groups, foot))

  const ent = entrance([top, head, hero, legend, groups, foot])
  return {
    prepare() {
      ent.prepare()
      cells.forEach((b) => {
        settle(b)
        b.style.opacity = '0'
      })
      void big.set(0, { animate: false })
      for (const k of ['unsub', 'sift', 'keep']) void legendOdo[k].set(0, { animate: false })
    },
    enter() {
      ent.play()
      renderCopy(true)
      // Bottom row first so the grid builds up like a stack.
      const rows = 5
      const cols = 8
      let k = 0
      for (let r = rows - 1; r >= 0; r--) {
        for (let c = 0; c < cols; c++) {
          const b = cells[r * cols + c]
          void dropIn(b, { height: 150, delay: 160 + k * WAVE_STEP, blinkOnLand: false })
          k++
        }
      }
      setTimeout(() => cells.forEach((b) => blink(b)), 160 + k * WAVE_STEP + 520)
    },
  }
}

/* ---------------------------------------------------------------------------------------- */
/* 5. Result                                                                                 */

export function buildResult(screen, ctx) {
  const { fx } = ctx
  const isUnsub = new Map(result.unsubIds.map((id) => [id, true]))
  const unsubCount = () => [...isUnsub.values()].filter(Boolean).length
  const keepCount = () => plan.total - unsubCount()
  const watched = () =>
    result.unsubIds.filter((id) => isUnsub.get(id)).reduce((a, id) => a + byId[id].w365, 0)

  const tower = { unsub: h('div.tower.tower-unsub'), keep: h('div.tower.tower-keep') }
  const COLOR = { unsub: 'var(--tomato)', keep: 'var(--mint)' }
  const block = (side) => eyeBlock({ size: 28, color: COLOR[side] })
  function fillTowers() {
    tower.unsub.replaceChildren(...Array.from({ length: unsubCount() }, () => block('unsub')))
    tower.keep.replaceChildren(...Array.from({ length: keepCount() }, () => block('keep')))
  }
  fillTowers()

  const score = { unsub: new Odometer(unsubCount()), keep: new Odometer(keepCount()) }
  const replayBtn = h('button.replay.press', { type: 'button' }, icon('replay', 22), '다시 보기')
  const top = h('div.topbar', backButton(ctx), replayBtn)
  const head = h(
    'div.result-head',
    h('h1', '정리 끝'),
    h('p.t-body', `${plan.total}장 다 넘겼어요`),
  )
  const towers = h('div.towers', { 'aria-hidden': 'true' }, tower.unsub, tower.keep)
  const scores = h(
    'div.scores',
    h('div.score.score-unsub', h('span.n', score.unsub.el), h('span.t-label', '구독 취소')),
    h('div.score.score-keep', h('span.n', score.keep.el), h('span.t-label', '유지')),
  )
  const topField = h('section.result-top.on-color', top, head, towers, scores)

  const factN = h('b.num')
  const factW = h('b.num')
  const fact = h(
    'p.r-fact',
    '구독 취소할 ',
    factN,
    '개, 지난 1년 동안 다 합쳐 ',
    factW,
    '번 봤어요',
  )
  const ctaLabel = h('span')
  const panel = h(
    'section.r-panel',
    fact,
    h('button.btn.btn-tomato.btn-block', { type: 'button' }, ctaLabel),
    h('p.r-note', 'Google 로그인 후 한 번 더 확인해요'),
    h(
      'button.btn.btn-raised.btn-block',
      { type: 'button' },
      icon('external', 22),
      '하나씩 직접 열기',
    ),
  )
  const listTitle = h('h2.t-sub')
  const rows = result.unsubIds.map((id) => {
    const c = byId[id]
    const mark = eyeBlock({ size: 28, color: COLOR.unsub })
    const row = h(
      'button.prow.rrow',
      { type: 'button', 'aria-pressed': 'false' },
      avatar(c, 40),
      h('span.rrow-text', h('b', c.name), h('small', `지난 1년 ${c.w365}회`)),
      mark,
    )
    row.addEventListener('click', () => flip(id, row, mark))
    return row
  })
  const list = h(
    'section',
    h('div.r-list-head', listTitle, h('p.t-small.muted', '누르면 유지로 바뀌어요')),
    h('div.plist.r-rows', rows),
  )
  const tools = h(
    'nav.plist',
    { 'aria-label': '도구' },
    [
      ['copy', '링크 목록 복사'],
      ['download', '파일로 저장'],
      ['archive', '결정 백업'],
      ['share', '친구에게 알려 주기'],
    ].map(([ic, label]) =>
      h(
        'button.prow',
        { type: 'button' },
        icon(ic, 22),
        h('span', label),
        icon('chevron-right', 20),
      ),
    ),
  )
  const body = h('div.result-body', panel, list, tools)
  screen.append(topField, body)

  function renderCopy() {
    const n = unsubCount()
    factN.textContent = String(n)
    factW.textContent = String(watched())
    ctaLabel.textContent = `YouTube에서 ${n}개 구독 취소하기`
    listTitle.textContent = `구독 취소할 채널 ${n}개`
  }
  renderCopy()

  // A tapped row moves one block from one tower to the other along an arc.
  const flights = new Set()
  function flip(id, row, mark) {
    const toKeep = isUnsub.get(id)
    isUnsub.set(id, !toKeep)
    row.setAttribute('aria-pressed', String(toKeep))
    paintBlock(mark, toKeep ? COLOR.keep : COLOR.unsub)
    squash(mark)
    blink(mark, 60)
    renderCopy()
    const fromSide = toKeep ? 'unsub' : 'keep'
    const toSide = toKeep ? 'keep' : 'unsub'
    const src = tower[fromSide].lastElementChild
    const dest = block(toSide)
    dest.style.visibility = 'hidden'
    tower[toSide].append(dest)
    void score[fromSide].set(tower[fromSide].children.length - 1)
    if (!src) return
    const from = rel(fx, src)
    src.remove()
    const to = rel(fx, dest)
    const f = throwBlock(fx, {
      from,
      to,
      size: 28,
      color: COLOR[fromSide],
      lift: 48,
      onLand(el) {
        flights.delete(f)
        el.remove()
        dest.style.visibility = ''
        squash(dest)
        blink(dest, 60)
        void score[toSide].set(tower[toSide].querySelectorAll('.eb:not([style*="hidden"])').length)
      },
    })
    flights.add(f)
  }

  let token = 0
  function celebrate() {
    const my = ++token
    for (const f of flights) f.cancel()
    flights.clear()
    fillTowers()
    const sky = towers.getBoundingClientRect().top - 24
    const landed = { unsub: 0, keep: 0 }
    void score.unsub.set(0, { animate: false })
    void score.keep.set(0, { animate: false })
    const all = []
    for (const side of ['unsub', 'keep']) {
      ;[...tower[side].children].forEach((b, i) => {
        b.style.opacity = '0'
        const height = Math.max(96, b.getBoundingClientRect().top - sky)
        all.push(
          dropIn(b, {
            height,
            delay: 200 + i * 35,
            blinkOnLand: false,
            onLand() {
              if (my !== token) return
              landed[side]++
              void score[side].set(landed[side])
            },
          }),
        )
      })
    }
    Promise.all(all).then(() => {
      if (my !== token) return
      setTimeout(() => {
        for (const b of towers.querySelectorAll('.eb')) blink(b)
      }, 120)
    })
  }
  replayBtn.addEventListener('click', celebrate)

  const ent = entrance([top, head, body])
  return {
    prepare() {
      token++
      ent.prepare()
      fillTowers()
      for (const b of towers.querySelectorAll('.eb')) b.style.opacity = '0'
      void score.unsub.set(0, { animate: false })
      void score.keep.set(0, { animate: false })
    },
    enter() {
      ent.play()
      celebrate()
    },
  }
}

/* ---------------------------------------------------------------------------------------- */
/* 6. Insights                                                                               */

export function buildInsights(screen, ctx) {
  const ins = insights
  const streak = new Odometer(ins.longestStreak)
  const top = h('div.topbar', backButton(ctx))
  const head = h('div.ins-head', h('h1.t-title', '내 시청 통계'), h('p.t-small.muted', ins.period))
  const sum = h(
    'section.field.ins-sum',
    h('p', `${ins.peak.day} ${ins.peak.hour}에 가장 많이 봐요`),
  )

  const streakBlocks = h(
    'div.streak-blocks',
    { 'aria-hidden': 'true' },
    Array.from({ length: ins.longestStreak }, () => h('i')),
  )
  const streakField = h(
    'section.field.ins-streak',
    h('p.t-label', '최장'),
    h('p.streak-line', h('span.t-score', streak.el), h('span.unit', '일 연속')),
    h('p.t-small', `${ins.streakUntil}까지`),
    streakBlocks,
    h('p.streak-now', h('span.t-label', `지금 ${ins.currentStreak}일째`)),
  )

  const stat = (label, ...value) =>
    h('div.ins-stat', h('p.t-small.muted', label), h('p.v', ...value))
  const stats = h(
    'section.ins-stats',
    stat('총 시청', fmt(ins.totalWatches), h('small', '회')),
    stat('시청한 날 하루 평균', String(ins.perDay), h('small', '회')),
    stat('구독 채널 비중', String(ins.subscribedShare), h('small', '%')),
    stat('1년 시청 시간', h('small', '약 '), String(ins.yearHours), h('small', '시간')),
  )

  // Heatmap: --raised plus four cobalt steps; the busiest cell turns into a sun eye block.
  const max = Math.max(...ins.heat.flat())
  let peak = { d: 0, hr: 0 }
  const heatGrid = h('div.heat-grid')
  ins.heat.forEach((row, d) =>
    row.forEach((v, hr) => {
      if (v === max) peak = { d, hr }
      const l = v === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v / max) * 4)))
      heatGrid.append(h('i', { 'data-l': String(l) }))
    }),
  )
  const peakBlock = eyeBlock({ size: 24, color: 'var(--sun)', cls: 'heat-peak' })
  heatGrid.append(peakBlock)
  const placePeak = () => {
    const cell = heatGrid.children[peak.d * 24 + peak.hr]
    peakBlock.style.left = `${cell.offsetLeft + cell.offsetWidth / 2 - 12}px`
    peakBlock.style.top = `${cell.offsetTop + cell.offsetHeight / 2 - 12}px`
  }
  const heat = h(
    'section.ins-card',
    h('h2.t-sub', '언제 보나요'),
    h(
      'div.heat',
      h(
        'div.heat-days',
        ins.days.map((d) => h('span', d)),
      ),
      heatGrid,
    ),
    h(
      'div.heat-hours',
      [0, 6, 12, 18, 23].map((hr) =>
        h('span', { style: { left: `${((hr + 0.5) / 24) * 100}%` } }, `${hr}시`),
      ),
    ),
    h(
      'div.heat-legend',
      '적음',
      ['var(--raised)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--cobalt)'].map(
        (c) => h('i', { style: { background: c } }),
      ),
      '많음',
    ),
  )

  // Months: one solid bar per month; only the busiest month in cobalt.
  const mMax = Math.max(...ins.monthly)
  const months = h(
    'div.months',
    { role: 'img', 'aria-label': `달마다 시청, 가장 많은 달 ${mMax}회` },
    ins.monthly.map((v) =>
      h(
        `span${v === mMax ? '.top' : ''}`,
        { style: { height: `${Math.max(6, (v / mMax) * 100)}%` } },
        v === mMax ? h('b', `${v}회`) : null,
      ),
    ),
  )
  const monthCard = h(
    'section.ins-card',
    h('h2.t-sub', '달마다'),
    months,
    h(
      'div.month-labels',
      ins.monthLabels.map((m, i) => h('span', { style: { left: `${(i * 6 * 100) / 24}%` } }, m)),
    ),
  )

  const [first, second, third, ...rest] = ins.top
  const pod = (c, rank) =>
    h(
      `div.pod.pod-${rank}`,
      avatar(c, 72),
      h('p.pod-name', c.name),
      h('p.pod-count.num', `${c.watches}회`),
      h('div.pod-block', String(rank)),
    )
  const topCard = h(
    'section.ins-card',
    h('h2.t-sub', '1년 동안 많이 본 채널'),
    h('div.podium', pod(second, 2), pod(first, 1), pod(third, 3)),
    h(
      'ol.ranks',
      rest.map((c, i) =>
        h(
          'li.rank',
          h('b', String(i + 4)),
          avatar(c, 32),
          h(
            'div.rank-main',
            h('p.rank-top', h('span', c.name), h('small', `${c.watches}회`)),
            h('span.rank-bar', {
              'aria-hidden': 'true',
              style: { width: `${(c.watches / first.watches) * 100}%` },
            }),
          ),
        ),
      ),
    ),
  )

  const sh = ins.shorts
  const split = h(
    'section.ins-card',
    h('h2.t-sub', '숏폼 · 롱폼'),
    h('p.t-small', sh.lean),
    h(
      'div.split',
      { 'aria-hidden': 'true' },
      h('i.short', { style: { flex: String(sh.short) } }),
      h('i.long', { style: { flex: String(sh.long) } }),
    ),
    h(
      'p.split-labels.t-label',
      h('span', '숏폼 ', h('b.num', `${sh.short}%`)),
      h('span', '롱폼 ', h('b.num', `${sh.long}%`)),
    ),
  )
  const later = h('div.ins', monthCard, topCard, split)
  later.style.padding = '0'
  const body = h('div.ins', head, sum, streakField, stats, heat, later)
  screen.append(top, body)
  requestAnimationFrame(placePeak)
  new ResizeObserver(placePeak).observe(heatGrid)

  const ent = entrance([head, sum, streakField, stats, heat, later])
  const sBlocks = [...streakBlocks.children]
  return {
    prepare() {
      ent.prepare()
      void streak.set(0, { animate: false })
      for (const b of [...sBlocks, peakBlock]) {
        settle(b)
        b.style.opacity = '0'
      }
    },
    enter() {
      ent.play()
      void streak.set(ins.longestStreak, { from: 0 })
      sBlocks.forEach(
        (b, i) => void dropIn(b, { height: 120, delay: 260 + i * WAVE_STEP, blinkOnLand: false }),
      )
      void dropIn(peakBlock, { height: 160, delay: 520 })
    },
  }
}

/**
 * A안 · 말랑 아케이드 board. Builds the data-driven parts of the six screens from shared/data.js,
 * wires the decks (shared/deck.js), and plays the motion from DESIGN.md once per frame when it
 * scrolls into view. ?static=1 renders every final state with no motion; ?theme=dark starts dark.
 */
import { createDeck } from '../shared/deck.js'
import { Spring } from '../shared/spring.js'
import {
  byId,
  deckOrder,
  insights,
  plan,
  reasons as REASONS,
  result,
  totals,
  uploads as UPLOADS,
} from '../shared/data.js'
import { hydrateIcons, icon } from './icons.js'
import { blink, blinkLoop, cherry, hop, setFace, wave } from './mascot.js'
import {
  EASE_IN_OUT,
  EASE_OUT,
  Roll,
  S,
  STATIC,
  ease,
  kick,
  kickFor,
  params,
  play,
  reduced,
  spring,
  wait,
} from './motion.js'

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const root = document.documentElement

/* ---------------------------------------------------------------- theme */

function setTheme(t) {
  root.dataset.theme = t
  for (const b of $$('[data-theme-set]'))
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === t))
}
setTheme(params.get('theme') === 'dark' ? 'dark' : 'light')
for (const b of $$('[data-theme-set]'))
  b.addEventListener('click', () => setTheme(b.dataset.themeSet))
if (STATIC) root.classList.add('is-static')

/* --------------------------------------------------- press (the 4px lip) */

function applyPressEase() {
  const e = ease('press')
  root.style.setProperty('--press-ease', e.easing)
  root.style.setProperty('--press-dur', `${e.duration}ms`)
}
applyPressEase()
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyPressEase)

const PRESS_MIN = 90
const downAt = new WeakMap()
function pressDown(el) {
  el.classList.add('is-down')
  downAt.set(el, performance.now())
}
function pressUp(el) {
  const left = PRESS_MIN - (performance.now() - (downAt.get(el) ?? 0))
  if (left > 0) setTimeout(() => el.classList.remove('is-down'), left)
  else el.classList.remove('is-down')
}
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  const el = e.target.closest('[data-press]')
  if (!el || el.getAttribute('aria-disabled') === 'true') return
  pressDown(el)
  const up = () => {
    pressUp(el)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    el.removeEventListener('pointerleave', up)
  }
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  el.addEventListener('pointerleave', up)
})
document.addEventListener('keydown', (e) => {
  if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return
  const el = e.target.closest?.('[data-press]')
  if (el && el === e.target) pressDown(el)
})
document.addEventListener('keyup', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  const el = e.target.closest?.('[data-press]')
  if (el) pressUp(el)
})
/** A short press for presses that come from elsewhere (keyboard on the deck). */
function pressFlash(el) {
  if (!el) return
  pressDown(el)
  pressUp(el)
}

/* ------------------------------------------------------------- helpers */

const GROUP_NAME = { never: '본 적 없음', stale: '오래 안 봄', rare: '뜸함', frequent: '자주 봄' }
const av = (ch, cls = '') =>
  `<span class="av${cls ? ` ${cls}` : ''}" style="--av: var(--av-${ch.tone})" aria-hidden="true">${esc(ch.initial)}</span>`

function recLine(rec) {
  if (rec === 'unsub')
    return `<span class="rec unsub"><span class="rec-ic">${icon('x', 14)}</span>구독 취소 추천</span>`
  if (rec === 'keep')
    return `<span class="rec keep"><span class="rec-ic">${icon('check', 14)}</span>유지 추천</span>`
  return `<span class="rec hold"><span class="rec-ic">${icon('minus', 14)}</span>판단 보류</span>`
}

function bars(values, cls = '') {
  const max = Math.max(1, ...values)
  return values
    .map((v) =>
      v
        ? `<span class="bar${cls}" style="height:${Math.max(12, (v / max) * 100).toFixed(1)}%"></span>`
        : '<span class="bar zero"></span>',
    )
    .join('')
}

const STAMPS =
  '<span class="stamp stamp-keep" aria-hidden="true">유지</span>' +
  '<span class="stamp stamp-unsub" aria-hidden="true">구독 취소</span>' +
  '<span class="stamp stamp-later" aria-hidden="true">나중에</span>'

/* cherry placeholders */
for (const el of $$('[data-cherry]')) {
  el.innerHTML = cherry({ size: Number(el.dataset.cherry), face: el.dataset.face || 'base' })
}
const svgIn = (el) => el?.querySelector('svg.cherry')

/* ------------------------------------------------------- rolling numbers */

const fmtComma = (n) => n.toLocaleString('en-US')
const FORMATS = { 'ins-total': fmtComma, 'ins-perday': (n) => n.toFixed(1) }
const rolls = {}
function initRoll(key, value) {
  const el = $(`[data-roll="${key}"]`)
  if (!el) return null
  rolls[key] = new Roll(el, value, { format: FORMATS[key] ?? ((n) => String(n)) })
  return rolls[key]
}

/* ======================================================= 1. 첫 화면 ===== */

// Numbers come from data.js (BRIEF.md: "숫자는 data.js에서"). BRIEF.md's example copy says 48회 for
// 주말 요리 연구소; data.js has 128 for that channel's year, so the demo shows 128 (reported).
const DEMO = [byId.ch0, byId.ch1, byId.ch2]

function renderDemo(ch) {
  const node = document.createElement('article')
  node.className = 'demo-card'
  node.innerHTML = `
    <div class="demo-top">${av(ch)}<div><h3 class="demo-name">${esc(ch.name)}</h3>${recLine(ch.rec)}</div></div>
    <div class="demo-bars" aria-hidden="true">${bars(ch.months.slice(-12))}</div>
    <div class="demo-foot"><span class="k">1년 시청</span><span class="t-num">${ch.w365}회</span></div>
    ${STAMPS}`
  return node
}

function stampsOf(card) {
  if (!card._stamps) {
    card._stamps = {
      right: card.querySelector('.stamp-keep'),
      left: card.querySelector('.stamp-unsub'),
      up: card.querySelector('.stamp-later'),
    }
  }
  return card._stamps
}
const STAMP_BASE = { right: 'rotate(-12deg)', left: 'rotate(12deg)', up: 'translateX(-50%)' }

function stampDrag({ dir, progress, card }) {
  const st = stampsOf(card)
  for (const k of ['right', 'left', 'up']) {
    const o = k === dir ? Math.min(1, Math.max(0, progress * 1.15 - 0.15)) : 0
    st[k].style.opacity = o.toFixed(3)
  }
}
/** onArm: the stamp pops to 1.15× and back on the `pop` spring. */
function popStamp(card, dir) {
  const el = stampsOf(card)[dir]
  if (!el) return
  kick('pop', kickFor('pop', 0.15), (v) => {
    el.style.transform = `${STAMP_BASE[dir]} scale(${(1 + v).toFixed(4)})`
  })
}

const demoPose = (d) => ({ scale: 1 - d * 0.04, y: d * 14, opacity: d < 3 ? 1 : 0 })
const welDeckEl = $('.wel-deck')
const peekBox = $('.wel-peek')
const peek = svgIn(peekBox)
let demoBusy = false
let demoToken = 0

/** The demo leans with nudge(), which has no onArm: pop the stamp when the lean crosses the line. */
function demoDrag(e) {
  stampDrag(e)
  const card = e.card
  if (e.dir && e.progress >= 1 && card._popped !== e.dir) {
    card._popped = e.dir
    popStamp(card, e.dir)
  } else if (e.progress < 0.9 && e.phase !== 'fly') card._popped = null
}

const welDeck = createDeck(welDeckEl, {
  items: [...DEMO, ...DEMO, ...DEMO],
  render: renderDemo,
  depth: 4,
  pose: demoPose,
  springs: { back: S.back, fly: S.fly, rise: S.rise },
  onDrag: demoDrag,
  onArm: () => {},
  onDecide: (dir) => {
    if (dir === 'left') wave(peek).then(() => setFace(peek, 'base'))
    else {
      setFace(peek, 'happy')
      hop(peekBox, 10).then(() => setFace(peek, 'base'))
    }
  },
  onTap: () => runDemo(),
  onEmpty: () => welDeck.reset(),
})

const peekY = new Spring(STATIC ? 0 : 72, S.hop, 0.1)
peekY.onChange((v) => (peekBox.style.transform = `translateY(${v.toFixed(2)}px)`))
peekY.set(STATIC ? 0 : 72)

async function runDemo() {
  if (demoBusy || welDeck.busy) return
  demoBusy = true
  const token = ++demoToken
  if (welDeck.index % 3 !== 0) welDeck.reset()
  if (peekY.value > 1) await Promise.race([peekY.to(0, { params: spring('hop') }), wait(500)])
  await wait(260)
  const steps = ['right', 'left', 'right']
  for (const dir of steps) {
    if (token !== demoToken) break
    await welDeck.nudge(dir, { amount: 0.4, hold: 380 })
    await wait(620)
  }
  await wait(200)
  if (welDeck.index >= 3 && !welDeck.busy) welDeck.reset()
  setFace(peek, 'base')
  demoBusy = false
}
function resetWelcome() {
  demoToken++
  demoBusy = false
  welDeck.reset()
  setFace(peek, 'base')
  peekY.set(STATIC ? 0 : 72)
}
blinkLoop(peek)

/* ========================================================== 2. 홈 ===== */

initRoll('home-subs', totals.subs)
{
  // mini heatmap: weekday columns × four evening hours, from the real heat data
  const hours = [12, 19, 21, 23]
  const max = Math.max(...insights.heat.flat())
  const cells = []
  for (const h of hours)
    for (let d = 0; d < 7; d++) {
      const r = insights.heat[d][h] / max
      const lv = r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.3 ? 2 : r > 0.12 ? 1 : 0
      cells.push(`<span style="background: var(--heat-${lv})"></span>`)
    }
  $('.mini-heat').innerHTML = cells.join('')
  // faded dot distribution for the locked 다른 사람과 비교 tile
  const cols = [1, 2, 3, 4, 5, 4, 3, 2, 1]
  let dots = ''
  cols.forEach((n, c) => {
    for (let i = 0; i < n; i++)
      dots += `<span style="left:${c * 14 + 2}px; bottom:${i * 12}px"></span>`
  })
  $('.mini-dots').innerHTML = dots
}

/* ================================================== 3. 정리 방식 ===== */

const PRESET = {
  rec: { never: 'unsub', stale: 'unsub', rare: 'sift', frequent: 'keep' },
  all: { never: 'sift', stale: 'sift', rare: 'sift', frequent: 'sift' },
}
const PRESET_LINE = {
  rec: '애매한 채널만 넘겨 보고, 나머지는 알아서 나눠 둘게요.',
  all: '40장을 한 장씩 다 넘겨 봐요.',
  custom: '분류마다 어떻게 나눌지 직접 골라요.',
}
const ACTION_OF = { unsub: 'unsub', sift: 'sift', keep: 'keep' }
const planState = { preset: 'rec', actions: { ...PRESET.rec } }
const groupsEl = $('#plan-groups')

groupsEl.innerHTML = plan.groups
  .map((g) => {
    const chs = g.ids.map((id) => byId[id])
    const shown = chs.slice(0, 7)
    const more = chs.length - shown.length
    return `<article class="group" data-key="${g.key}">
      <div class="g-head">
        <p class="g-name">${esc(g.name)}<span class="g-count">${chs.length}</span></p>
        <button type="button" class="g-info" aria-label="${esc(g.name)} 기준 보기" data-rule="${g.key}">${icon('info', 22)}</button>
        <div class="seg seg-sm seg-decide" role="radiogroup" aria-label="${esc(g.name)}">
          ${['unsub', 'sift', 'keep']
            .map(
              (v) =>
                `<button type="button" role="radio" data-v="${v}" aria-checked="${g.action === v}"><span class="face">${v === 'unsub' ? '구독 취소' : v === 'sift' ? '직접' : '유지'}</span></button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="g-avatars" aria-hidden="true">${shown.map((c) => av(c)).join('')}${more > 0 ? `<span class="g-more">+${more}</span>` : ''}</div>
    </article>`
  })
  .join('')
$('[data-plan-total]').textContent = String(plan.total)

const countOf = Object.fromEntries(plan.groups.map((g) => [g.key, g.ids.length]))
function planCounts() {
  const c = { unsub: 0, sift: 0, keep: 0 }
  for (const [k, a] of Object.entries(planState.actions)) c[ACTION_OF[a]] += countOf[k]
  return c
}
{
  const c = planCounts()
  initRoll('plan-sift', c.sift)
  initRoll('plan-sift-l', c.sift)
  initRoll('plan-sift-b', c.sift)
  initRoll('plan-unsub', c.unsub)
  initRoll('plan-keep', c.keep)
}

/* ratio bar: three boundaries on the `fill` spring, segments clipped (clip-path only). b3 is the
   filled end, so the bar can fill from the left when the screen comes into view. */
const ratioEl = $('#plan-ratio')
const [segU, segS, segK] = $$('.ratio-seg', ratioEl)
const b1 = new Spring(0, S.fill, 0.0005)
const b2 = new Spring(0, S.fill, 0.0005)
const b3 = new Spring(1, S.fill, 0.0005)
function drawRatio() {
  const W = ratioEl.clientWidth || 350
  const end = b3.value * W
  const x1 = Math.min(b1.value * W, end)
  const x2 = Math.min(b2.value * W, end)
  const clip = (el, l, r) => {
    if (r - l <= 0.5) el.style.clipPath = `inset(0 ${W / 2}px 0 ${W / 2}px)`
    else el.style.clipPath = `inset(0 ${(W - r).toFixed(2)}px 0 ${l.toFixed(2)}px round 999px)`
  }
  // 4px between segments: 2px off each side of an inner boundary
  const g = (x) => (x > 0.5 && x < end - 0.5 ? 2 : 0)
  clip(segU, 0, x1 - g(x1))
  clip(segS, x1 + g(x1), x2 - g(x2))
  clip(segK, x2 + g(x2), end)
}
for (const b of [b1, b2, b3]) b.onChange(drawRatio)
function setRatio(animate) {
  const c = planCounts()
  const t1 = c.unsub / plan.total
  const t2 = (c.unsub + c.sift) / plan.total
  if (animate) {
    b1.to(t1, { params: spring('fill') })
    b2.to(t2, { params: spring('fill') })
    b3.to(1, { params: spring('fill') })
  } else {
    b1.set(t1)
    b2.set(t2)
    b3.set(1)
  }
  drawRatio()
}

// The headline reads right at the edges too: every card, or none at all.
const planHead = $('.plan-head')
const planHeadRest = $('.plan-head-rest')
const planBtnLabel = $('.plan-btn-label')
const planBtnResult = $('.plan-btn-result')
function updatePlan(animate = true) {
  const c = planCounts()
  for (const [k, v] of [
    ['plan-sift', c.sift],
    ['plan-sift-l', c.sift],
    ['plan-sift-b', c.sift],
    ['plan-unsub', c.unsub],
    ['plan-keep', c.keep],
  ]) {
    if (animate) rolls[k].to(v)
    else rolls[k].snap(v)
  }
  setRatio(animate)
  $('#plan-line').textContent = PRESET_LINE[planState.preset]
  planHead.dataset.state = c.sift === 0 ? 'none' : c.sift === plan.total ? 'all' : 'some'
  planHeadRest.textContent =
    c.sift === 0
      ? '넘길 카드가 없어요'
      : c.sift === plan.total
        ? '장 다 넘겨요'
        : '장만 넘기면 돼요'
  planBtnLabel.hidden = c.sift === 0
  planBtnResult.hidden = c.sift !== 0
}

/* the large three-way choice: a white pill that slides on the `press` spring */
function makeSeg(segEl, { onChange, initial = 0 } = {}) {
  const opts = $$(':scope > button', segEl)
  const pill = document.createElement('span')
  pill.className = 'seg-pill'
  segEl.prepend(pill)
  const x = new Spring(0, S.press, 0.2)
  const place = () => {
    const o = opts[seg.index]
    pill.style.width = `${o.offsetWidth}px`
    return o.offsetLeft - 4
  }
  x.onChange((v) => (pill.style.transform = `translateX(${v.toFixed(2)}px)`))
  const seg = {
    index: initial,
    select(i, { animate = true, silent = false } = {}) {
      seg.index = i
      opts.forEach((o, k) => o.setAttribute('aria-checked', String(k === i)))
      const tx = place()
      if (animate) x.to(tx, { params: spring('press') })
      else x.set(tx)
      if (!silent) onChange?.(i)
    },
  }
  opts.forEach((o, i) => o.addEventListener('click', () => seg.index !== i && seg.select(i)))
  segEl.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const i = (seg.index + d + opts.length) % opts.length
    seg.select(i)
    opts[i].focus()
  })
  requestAnimationFrame(() => seg.select(initial, { animate: false, silent: true }))
  new ResizeObserver(() => x.set(place())).observe(segEl)
  return seg
}

const PRESET_KEYS = ['rec', 'all', 'custom']
const presetSeg = makeSeg($('#plan-preset'), {
  onChange: (i) => {
    planState.preset = PRESET_KEYS[i]
    if (PRESET[planState.preset]) planState.actions = { ...PRESET[planState.preset] }
    syncGroupSegs(true)
    updatePlan(true)
  },
})

/* the small decision choice in each group card: the chosen option fills and pops */
function popFace(btn) {
  const face = btn.querySelector('.face')
  kick('pop', kickFor('pop', 0.08), (v) => (face.style.transform = `scale(${(1 + v).toFixed(4)})`))
}
function syncGroupSegs(animate) {
  for (const card of $$('.group', groupsEl)) {
    const a = planState.actions[card.dataset.key]
    for (const b of $$('.seg-decide > button', card)) {
      const on = b.dataset.v === a
      const was = b.getAttribute('aria-checked') === 'true'
      b.setAttribute('aria-checked', String(on))
      if (on && !was && animate) popFace(b)
    }
  }
}
groupsEl.addEventListener('click', (e) => {
  const b = e.target.closest('.seg-decide > button')
  if (!b) return
  const key = b.closest('.group').dataset.key
  if (planState.actions[key] === b.dataset.v) return
  planState.actions[key] = b.dataset.v
  const matches = Object.entries(PRESET).find(([, p]) =>
    Object.keys(p).every((k) => p[k] === planState.actions[k]),
  )
  const preset = matches ? matches[0] : 'custom'
  if (preset !== planState.preset) {
    planState.preset = preset
    presetSeg.select(PRESET_KEYS.indexOf(preset), { silent: true })
  }
  syncGroupSegs(true)
  updatePlan(true)
})
syncGroupSegs(false)

/* info: the rule as a small popover that opens from its button (`sheet` spring, no bounce) */
const ruleEl = $('#plan-rule')
let ruleFor = null
function closeRule() {
  if (!ruleFor) return
  ruleFor = null
  const a = play(
    ruleEl,
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'scale(0.96)' },
    ],
    'sheet',
  )
  a.finished.then(() => !ruleFor && (ruleEl.hidden = true))
}
groupsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rule]')
  if (!b) return
  if (ruleFor === b) return closeRule()
  const g = plan.groups.find((x) => x.key === b.dataset.rule)
  ruleFor = b
  $('.pop-rule-name', ruleEl).textContent = g.name
  $('.pop-rule-text', ruleEl).textContent = g.rule
  const screen = b.closest('.screen')
  const sr = screen.getBoundingClientRect()
  const br = b.getBoundingClientRect()
  const left = Math.max(20, Math.min(br.left - sr.left - 12, sr.width - 300))
  ruleEl.style.left = `${left}px`
  ruleEl.style.top = `${br.bottom - sr.top + screen.scrollTop + 2}px`
  ruleEl.style.setProperty('--origin', `${br.left - sr.left - left + 24}px 0`)
  ruleEl.hidden = false
  play(
    ruleEl,
    [
      { opacity: 0, transform: 'scale(0.96)' },
      { opacity: 1, transform: 'none' },
    ],
    'sheet',
  )
})
document.addEventListener('pointerdown', (e) => {
  if (ruleFor && !e.target.closest('#plan-rule, [data-rule]')) closeRule()
})
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeRule())

function resetPlan() {
  closeRule()
  planState.preset = 'rec'
  planState.actions = { ...PRESET.rec }
  presetSeg.select(0, { animate: false, silent: true })
  syncGroupSegs(false)
  updatePlan(false)
}

/* ===================================================== 4. 카드 덱 ===== */

function reasonsFor(ch) {
  if (REASONS[ch.id]) return REASONS[ch.id]
  if (ch.group === 'stale')
    return [`마지막 시청 ${ch.last}`, '채널 최근 영상 6개 중 본 영상이 없어요']
  if (ch.group === 'rare')
    return [
      ch.w365 ? `지난 1년 시청 ${ch.w365}회뿐` : '지난 1년 동안 본 영상이 없어요',
      `마지막 시청 ${ch.last}`,
    ]
  if (ch.group === 'never') return ['시청 기록에 이 채널 영상이 없어요']
  return [`지난 90일 ${ch.w90}회 시청`, '이번 달에도 월 4회 이상 시청']
}
// Only 옛날 게임 리뷰 has uploads in data.js; other cards reuse its four durations in their own tones.
const uploadsFor = (ch) =>
  UPLOADS[ch.id] ?? UPLOADS.ch1.map((u, k) => ({ ...u, tone: (ch.tone + k * 3 + 1) % 8 }))
const REASON_IC = { unsub: 'x', keep: 'check', hold: 'minus' }

function renderCard(ch) {
  const node = document.createElement('article')
  node.className = 'card'
  const badLast = ch.group === 'stale' || ch.group === 'never'
  const badRecent = ch.recentWatched === 0 && badLast
  const ticks = [
    ["'24", 1],
    ["'25", 13],
    ["'26", 25],
  ]
  node.innerHTML = `
    <div class="card-top">${av(ch)}<div class="card-id"><h3 class="card-name">${esc(ch.name)}</h3>${recLine(ch.rec)}</div></div>
    <p class="card-meta">${GROUP_NAME[ch.group]} · ${esc(ch.handle)} · ${esc(ch.subs)}</p>
    <div class="stats4">
      <div class="stat4"><p class="stat4-k">지난 90일</p><p class="stat4-v">${ch.w90}회</p></div>
      <div class="stat4"><p class="stat4-k">지난 1년</p><p class="stat4-v">${ch.w365}회</p></div>
      <div class="stat4"><p class="stat4-k">마지막 시청</p><p class="stat4-v${badLast ? ' bad' : ''}">${esc(ch.last)}</p></div>
      <div class="stat4"><p class="stat4-k">최근 영상</p><p class="stat4-v${badRecent ? ' bad' : ''}">${ch.recentWatched}/6<small> 시청</small></p></div>
    </div>
    <div class="months36" aria-hidden="true">
      <div class="months36-bars">${bars(ch.months)}</div>
      <div class="months36-axis">${ticks.map(([t, i]) => `<span style="left:${((i / 36) * 100).toFixed(2)}%">${t}</span>`).join('')}</div>
    </div>
    <ul class="reasons ${ch.rec}">${reasonsFor(ch)
      .slice(0, 2)
      .map((r) => `<li>${icon(REASON_IC[ch.rec], 18)}<span>${esc(r)}</span></li>`)
      .join('')}</ul>
    <div class="uploads">
      <p class="uploads-k">최근 업로드</p>
      <div class="thumbs">${uploadsFor(ch)
        .map(
          (u) =>
            `<span class="thumb" style="--av: var(--av-${u.tone})" title="${esc(u.title)}"><b>${esc(u.dur)}</b></span>`,
        )
        .join('')}</div>
    </div>
    ${STAMPS}`
  return node
}

const DECKSIZE = totals.subs - totals.decided // 34 cards: 7th … 40th
const deckItems = Array.from({ length: DECKSIZE }, (_, i) => deckOrder[i % deckOrder.length])
const mainPose = (d) => ({ scale: 1 - d * 0.04, y: d * 24, opacity: d < 3 ? 1 : 0 })
const hud = { done: totals.decided, keep: totals.keep, unsub: totals.unsub, skip: totals.skip }
const DIR_KEY = { right: 'keep', left: 'unsub', up: 'skip' }
const actBtn = (dir) => $(`.scr-deck [data-act="${dir}"]`)
let armed = null

initRoll('deck-done', hud.done)
initRoll('deck-keep', hud.keep)
initRoll('deck-unsub', hud.unsub)
initRoll('deck-skip', hud.skip)
$('[data-deck-total]').textContent = String(totals.subs)

/* progress bar: translateX on the `fill` spring, a highlight passes the filled end (400ms linear) */
function makeProgress(barEl, value, max) {
  const fill = $('.hud-fill', barEl)
  const shine = $('.hud-shine', barEl)
  const s = new Spring(value / max, S.fill, 0.0005)
  s.onChange((v) => (fill.style.transform = `translateX(${((v - 1) * 100).toFixed(3)}%)`))
  s.set(value / max)
  return {
    to(v, animate = true) {
      barEl.setAttribute('aria-valuenow', String(v))
      if (!animate) return s.set(v / max)
      const grew = v / max > s.target
      s.to(v / max, { params: spring('fill') })
      if (grew && !reduced())
        shine.animate(
          [
            { opacity: 0, transform: 'translateX(-56px)' },
            { opacity: 1, transform: 'translateX(-24px)', offset: 0.45 },
            { opacity: 0, transform: 'translateX(12px)' },
          ],
          { duration: 400, easing: 'linear', delay: 120 },
        )
    },
  }
}
const deckBar = makeProgress($('.scr-deck .hud-bar'), hud.done, totals.subs)

function setArmed(dir) {
  if (armed === dir) return
  if (armed) actBtn(armed)?.classList.remove('is-armed')
  armed = dir
  if (dir) actBtn(dir)?.classList.add('is-armed')
}

function updateHud(changed) {
  rolls['deck-done'].to(hud.done)
  rolls[`deck-${changed}`].to(hud[changed])
  deckBar.to(hud.done)
}

const mainDeckEl = $('#main-deck')
let fromButton = false
const mainDeck = createDeck(mainDeckEl, {
  items: deckItems,
  render: renderCard,
  depth: 4,
  pose: mainPose,
  springs: { back: S.back, fly: S.fly, rise: S.rise },
  onDrag: stampDrag,
  onArm: (dir, card) => {
    setArmed(dir)
    if (dir) popStamp(card, dir)
  },
  onDecide: (dir, item, card) => {
    if (armed !== dir) popStamp(card, dir)
    else stampsOf(card)[dir].style.opacity = '1'
    setArmed(null)
    if (!fromButton) pressFlash(actBtn(dir))
    fromButton = false
    hud.done++
    hud[DIR_KEY[dir]]++
    updateHud(DIR_KEY[dir])
    if (hud.done === totals.subs / 2) milestone('반 왔어요')
    if (hud.done === totals.subs - 1) milestone('마지막 한 장')
  },
  onUndo: (item, dir, card) => {
    hud.done--
    hud[DIR_KEY[dir]]--
    updateHud(DIR_KEY[dir])
    const st = stampsOf(card)
    for (const k in st) st[k].style.opacity = '0'
  },
  onEmpty: () => setTimeout(resetDeck, 900),
})

for (const b of $$('.scr-deck [data-act]')) {
  b.addEventListener('click', () => {
    const a = b.dataset.act
    if (a === 'undo') return void mainDeck.undo()
    fromButton = true
    if (!mainDeck.swipe(a)) fromButton = false
  })
}
// Arrow keys and Z work anywhere on the deck screen, not only when the card stack has focus.
$('.scr-deck').addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.target === mainDeckEl) return
  const map = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up' }
  if (map[e.key]) {
    e.preventDefault()
    mainDeck.swipe(map[e.key])
  } else if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault()
    pressFlash(actBtn('undo'))
    mainDeck.undo()
  }
})
mainDeckEl.addEventListener('keydown', (e) => {
  if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') pressFlash(actBtn('undo'))
})

function resetDeck() {
  resetMilestone()
  mainDeck.reset()
  Object.assign(hud, {
    done: totals.decided,
    keep: totals.keep,
    unsub: totals.unsub,
    skip: totals.skip,
  })
  for (const k of ['done', 'keep', 'unsub', 'skip']) rolls[`deck-${k}`].snap(hud[k])
  deckBar.to(hud.done, false)
  setArmed(null)
}

/* 이정표: 체리 springs up from the bottom edge with one short line, then goes back down */
const msEl = $('#milestone')
const msBox = $('.ms-cherry', msEl)
const msSvg = svgIn(msBox)
const msBubble = $('.ms-bubble', msEl)
const deckScreen = $('.scr-deck')
const MS_DOWN = 80
const msY = new Spring(MS_DOWN, S.hop, 0.1)
msY.onChange((v) => (msBox.style.transform = `translateY(${v.toFixed(2)}px)`))
msY.set(MS_DOWN)
let msToken = 0
async function milestone(text) {
  const token = ++msToken
  $('.ms-text', msBubble).textContent = text
  setFace(msSvg, 'happy')
  deckScreen.classList.add('ms-on')
  msY.to(0, { params: spring('hop') })
  await wait(160)
  if (token !== msToken) return
  play(
    msBubble,
    [
      { opacity: 0, transform: 'scale(0.9)' },
      { opacity: 1, transform: 'none' },
    ],
    'pop',
    { fill: 'forwards' },
  )
  await wait(1600)
  if (token !== msToken) return
  play(
    msBubble,
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'scale(0.96)' },
    ],
    'sheet',
    { fill: 'forwards' },
  )
  await msY.to(MS_DOWN, { params: S.sheet })
  if (token === msToken) deckScreen.classList.remove('ms-on')
}
function resetMilestone() {
  msToken++
  msY.set(MS_DOWN)
  msBubble.getAnimations().forEach((a) => a.cancel())
  deckScreen.classList.remove('ms-on')
}

/* ================================================== 5. 정리 결과 ===== */

const sieveEl = $('#sieve')
const sieveBox = $('.sieve-cherry', sieveEl)
const sieveSvg = svgIn(sieveBox)
// Geometry in #sieve px. 체리 is 160px at (95,150): rim center (175,230), radius 64, bottom ~300.
// The heap sits in the bowl as a 4-3-2-1 pyramid of 40px avatars.
const HEAP = [
  [121, 176],
  [157, 158],
  [193, 158],
  [229, 176],
  [139, 132],
  [175, 124],
  [211, 132],
  [157, 94],
  [193, 94],
  [175, 58],
]
// Red rims sit where a straight drop stays hidden behind the rim (|x − 175| ≤ 44), left to right
// so they never cross on the way to the tray; `FALL_DELAY` drops the lowest first, 70ms apart.
const FALL_SLOTS = [4, 1, 8, 6]
const FALL_DELAY = [70, 0, 210, 140]
const BELOW = 318 // just under 체리, where a dropped channel comes out
const TRAY = [0, 1, 2, 3].map((k) => [44 + k * 50, 372])
// Green rims and where each settles once the holes open: everything drops into the gaps.
const STAY_SLOTS = [0, 2, 3, 5, 7, 9]
const KEEP_PILE = [
  [137, 165],
  [175, 156],
  [213, 165],
  [194, 128],
  [156, 128],
  [175, 92],
]
// Paint order: bottom row behind 체리's hands, upper rows above the row under them.
const KEEP_Z = [2, 2, 2, 3, 3, 5]
const fallChs = ['ch3', 'ch1', 'ch6', 'ch2'].map((id) => byId[id])
const stayChs = ['ch0', 'ch4', 'ch8', 'ch9', 'ch13', 'ch18'].map((id) => byId[id])

function makeSieveAv(ch, cls) {
  const wrap = document.createElement('span')
  wrap.innerHTML = av(ch, `sieve-av ${cls}`)
  const el = wrap.firstElementChild
  sieveEl.appendChild(el)
  const p = { el, x: new Spring(0, S.hop, 0.2), y: new Spring(0, S.hop, 0.2) }
  const apply = () =>
    (el.style.transform = `translate(${p.x.value.toFixed(2)}px, ${p.y.value.toFixed(2)}px)`)
  p.x.onChange(apply)
  p.y.onChange(apply)
  p.put = (x, y) => {
    p.x.set(x)
    p.y.set(y)
    el.style.translate = ''
  }
  return p
}
const falling = fallChs.map((ch) => makeSieveAv(ch, 'u'))
const staying = stayChs.map((ch) => makeSieveAv(ch, 'k'))
staying.forEach((p, i) => (p.el.style.zIndex = String(KEEP_Z[i])))
initRoll('res-keep', result.keep)
initRoll('res-unsub', result.unsub)
initRoll('res-unsub-b', result.unsub)
initRoll('res-unsub-l', result.unsub)
for (const el of $$('[data-res-total]')) el.textContent = String(result.total)

function sieveFinal() {
  falling.forEach((p, i) => p.put(...TRAY[i]))
  staying.forEach((p, i) => p.put(...KEEP_PILE[i]))
  setFace(sieveSvg, 'proud')
}
function sieveStart() {
  falling.forEach((p, i) => p.put(...HEAP[FALL_SLOTS[i]]))
  staying.forEach((p, i) => p.put(...HEAP[STAY_SLOTS[i]]))
  setFace(sieveSvg, 'base')
}

let sieveToken = 0
async function playSieve() {
  const token = ++sieveToken
  const live = () => token === sieveToken
  for (const p of [...falling, ...staying]) p.el.getAnimations().forEach((a) => a.cancel())
  sieveBox.getAnimations().forEach((a) => a.cancel())
  sieveStart()
  rolls['res-keep'].snap(0)
  rolls['res-unsub'].snap(0)
  if (reduced()) {
    // Less motion: no shaking or falling. The channels fade into place and only the face changes.
    await wait(200)
    if (!live()) return
    sieveFinal()
    for (const p of [...falling, ...staying]) play(p.el, [{ opacity: 0 }, { opacity: 1 }], 'sheet')
    rolls['res-keep'].snap(resultState.keep)
    rolls['res-unsub'].snap(resultState.unsub)
    return
  }
  await wait(420)
  if (!live()) return
  // 1. 체리 shakes the sieve three times, ±8°, 120ms a swing; the heap jiggles along
  const swing = [0, 8, -8, 8, -8, 8, 0].map((d) => ({
    transform: `rotate(${d}deg)`,
    easing: EASE_IN_OUT,
  }))
  sieveBox.animate(swing, { duration: 120 * 6 })
  const jiggle = [0, 5, -5, 5, -5, 5, 0].map((d) => ({
    translate: `${d}px 0`,
    easing: EASE_IN_OUT,
  }))
  for (const p of [...falling, ...staying]) p.el.animate(jiggle, { duration: 120 * 6 })
  await wait(120 * 6)
  if (!live()) return
  // 2. red rims drop straight through, hidden behind 체리, then hop into the tray (70ms apart)
  falling.forEach((p, i) => {
    setTimeout(() => {
      if (!live()) return
      p.y.to(BELOW, { params: S.fly, velocity: 1200 })
      setTimeout(() => {
        if (!live()) return
        p.x.to(TRAY[i][0], { params: S.hop })
        p.y.to(TRAY[i][1], { params: S.hop })
      }, 200)
    }, FALL_DELAY[i])
  })
  // 3. the green rims hop once and settle into the gaps
  await wait(160)
  if (!live()) return
  staying.forEach((p, i) => {
    setTimeout(() => {
      if (!live()) return
      p.x.to(KEEP_PILE[i][0], { params: S.hop })
      p.y.to(KEEP_PILE[i][1], { params: S.hop, velocity: -kickFor('hop', 16) })
    }, i * 40)
  })
  await wait(260)
  if (!live()) return
  rolls['res-unsub'].to(resultState.unsub, { from: 0 })
  await wait(160)
  if (!live()) return
  rolls['res-keep'].to(resultState.keep, { from: 0 })
  await wait(560)
  if (!live()) return
  // 4. proud face, one hop
  setFace(sieveSvg, 'proud')
  hop(sieveBox, 10)
}
$('#sieve-replay').addEventListener('click', () => playSieve())
blinkLoop(sieveSvg)

/* the list: tap a row to move it from 구독 취소 to 유지 (and back) */
const resultState = { unsub: result.unsub, keep: result.keep }
const resList = $('#res-list')
function chanRow(ch, kept = false) {
  return `<li><button type="button" class="row chan-row" aria-pressed="${kept}" data-id="${ch.id}">
    <span class="flash"></span>${av(ch)}
    <span class="chan-txt"><span class="chan-name">${esc(ch.name)}</span><span class="chan-sub">지난 1년 ${ch.w365}회</span></span>
    <span class="mark"><span class="mark-x">${icon('x', 18)}</span><span class="mark-c">${icon('check', 18)}</span></span>
  </button></li>`
}
resList.innerHTML = result.unsubIds.map((id) => chanRow(byId[id])).join('')

function flipRow(row) {
  const kept = row.getAttribute('aria-pressed') !== 'true'
  row.setAttribute('aria-pressed', String(kept))
  const mark = kept ? $('.mark-c', row) : $('.mark-x', row)
  play(
    mark,
    [
      { transform: 'scale(0.6)', opacity: 0 },
      { transform: 'none', opacity: 1 },
    ],
    'pop',
  )
  if (kept) {
    $('.flash', row).animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], {
      duration: reduced() ? 300 : 700,
      easing: EASE_OUT,
    })
  }
  return kept
}
resList.addEventListener('click', (e) => {
  const row = e.target.closest('.chan-row')
  if (!row) return
  const kept = flipRow(row)
  resultState.unsub += kept ? -1 : 1
  resultState.keep += kept ? 1 : -1
  for (const k of ['res-unsub', 'res-unsub-b', 'res-unsub-l'])
    rolls[k].to(resultState.unsub, { spring: 'pop' })
  rolls['res-keep'].to(resultState.keep, { spring: 'pop' })
  const watches = $$('.chan-row[aria-pressed="false"]', resList).reduce(
    (a, r) => a + byId[r.dataset.id].w365,
    0,
  )
  $('[data-res-unsub]').textContent = String(resultState.unsub)
  $('[data-res-watch]').textContent = String(watches)
  if (kept && sieveSvg.getAttribute('data-face') === 'proud') {
    setFace(sieveSvg, 'surprised')
    setTimeout(
      () => sieveSvg.getAttribute('data-face') === 'surprised' && setFace(sieveSvg, 'proud'),
      900,
    )
  }
})
$('[data-res-unsub]').textContent = String(result.unsub)
$('[data-res-watch]').textContent = String(result.unsubWatches365)

function resetResult() {
  sieveToken++
  for (const row of $$('.chan-row', resList)) row.setAttribute('aria-pressed', 'false')
  Object.assign(resultState, { unsub: result.unsub, keep: result.keep })
  for (const k of ['res-unsub', 'res-unsub-b', 'res-unsub-l']) rolls[k].snap(result.unsub)
  rolls['res-keep'].snap(result.keep)
  $('[data-res-unsub]').textContent = String(result.unsub)
  $('[data-res-watch]').textContent = String(result.unsubWatches365)
}

/* =============================================== 6. 내 시청 통계 ===== */

$('#ins-period').textContent = insights.period
$('#ins-peak').textContent = `${insights.peak.day} ${insights.peak.hour}에 가장 많이 봐요`
$('#streak-date').textContent = `${insights.streakUntil}까지`
setFace(svgIn($('.ins-cherry')), 'happy')
initRoll('streak', insights.longestStreak)
initRoll('streak-now', insights.currentStreak)
initRoll('ins-total', insights.totalWatches)
initRoll('ins-perday', insights.perDay)
initRoll('ins-share', insights.subscribedShare)
initRoll('ins-hours', insights.yearHours)
$('#streak-days').innerHTML = Array.from(
  { length: 7 },
  (_, i) => `<span class="${i >= 7 - insights.currentStreak ? 'on' : ''}"></span>`,
).join('')

{
  const flat = insights.heat.flat()
  const max = Math.max(...flat)
  const peakAt = flat.lastIndexOf(max) // 일요일 밤 11시, the cell the summary names
  let html = ''
  insights.days.forEach((day, d) => {
    html += `<span class="day">${day}</span>`
    insights.heat[d].forEach((v, h) => {
      const r = v / max
      const lv = r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.3 ? 2 : r > 0.12 ? 1 : 0
      const peak = d * 24 + h === peakAt ? ' peak' : ''
      html += `<span class="cell l${lv}${peak}" title="${day} ${h}시 ${v}회"></span>`
    })
  })
  $('#heat').innerHTML = html
  $('#heat-hours').innerHTML = [0, 6, 12, 18]
    .map((h) => `<span style="left:${((h / 24) * 100).toFixed(2)}%">${h}시</span>`)
    .join('')
  $('#heat-scale').innerHTML = [0, 1, 2, 3, 4]
    .map((l) => `<span style="background: var(--heat-${l})"></span>`)
    .join('')
}
{
  const m = insights.monthly
  const max = Math.max(...m)
  const peakAt = m.indexOf(max)
  // The value sits over the peak bar; at either end it aligns to the bar edge instead of centering.
  const edge = peakAt > m.length - 3 ? ' end' : peakAt < 2 ? ' start' : ''
  $('#months').innerHTML = `
    <div class="months-bars">${m
      .map(
        (v, i) =>
          `<span class="mbar${i === peakAt ? ' peak' : ''}" style="height:${((v / max) * 100).toFixed(1)}%">${i === peakAt ? `<span class="mbar-val${edge}">${v}회</span>` : ''}</span>`,
      )
      .join('')}</div>
    <div class="months-axis">${insights.monthLabels
      .map((l, k) => `<span style="left:${(((k * 6) / 24) * 100).toFixed(2)}%">${l}</span>`)
      .join('')}</div>`
}
{
  const t = insights.top
  const pod = (ch, rank) =>
    `<div class="pod p${rank}">${av(ch)}<div class="pod-block"><span>${rank}</span></div><p class="pod-name">${esc(ch.name)}</p><p class="pod-n">${ch.watches}회</p></div>`
  $('#podium').innerHTML = pod(t[1], 2) + pod(t[0], 1) + pod(t[2], 3)
  const max = t[0].watches
  $('#top-list').innerHTML = t
    .slice(3)
    .map(
      (ch, i) =>
        `<li><span class="rank">${i + 4}</span>${av(ch)}<div class="top-main"><p class="top-name">${esc(ch.name)}</p><div class="top-track"><span class="top-fill" style="width:${((ch.watches / max) * 100).toFixed(1)}%"></span></div></div><span class="top-n">${ch.watches}회</span></li>`,
    )
    .join('')
}
{
  const { short, long, lean } = insights.shorts
  $('#ins-lean').textContent = lean
  $('.split-a').style.flex = String(short)
  $('.split-b').style.flex = String(long)
  $('#split-short').textContent = `${short}%`
  $('#split-long').textContent = `${long}%`
}

function playStreak() {
  $('#streak-days').classList.remove('is-waiting')
  rolls.streak.to(insights.longestStreak, { from: 0 })
  rolls['streak-now'].to(insights.currentStreak, { from: 0 })
  const on = $$('#streak-days .on')
  on.forEach((el, i) =>
    play(
      el,
      [
        { opacity: 0.2, transform: 'scaleY(0.4)' },
        { opacity: 1, transform: 'none' },
      ],
      'pop',
      { delay: 380 + i * 70, fill: 'backwards' },
    ),
  )
  setTimeout(() => {
    const f = $('.streak-flame')
    kick('pop', kickFor('pop', 0.15), (v) => (f.style.scale = `${(1 + v).toFixed(4)}`))
  }, 640)
}
function playMonths() {
  $('#months').classList.remove('is-waiting')
  $$('#months .mbar').forEach((el, i) =>
    play(el, [{ transform: 'scaleY(0)' }, { transform: 'none' }], 'fill', {
      delay: i * 18,
      fill: 'backwards',
    }),
  )
}
function playTop() {
  $('#podium').classList.remove('is-waiting')
  $('#top-list').classList.remove('is-waiting')
  $$('#podium .av').forEach((el, i) =>
    play(
      el,
      [
        { transform: 'translateY(-14px)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      'hop',
      {
        delay: [120, 0, 220][i],
        fill: 'backwards',
      },
    ),
  )
  $$('#top-list .top-fill').forEach((el, i) =>
    play(el, [{ transform: 'scaleX(0)' }, { transform: 'none' }], 'fill', {
      delay: 200 + i * 40,
      fill: 'backwards',
    }),
  )
}
function playStats() {
  const to = {
    'ins-total': insights.totalWatches,
    'ins-perday': insights.perDay,
    'ins-share': insights.subscribedShare,
    'ins-hours': insights.yearHours,
  }
  for (const [k, v] of Object.entries(to)) rolls[k].to(v, { from: 0 })
}

/* ======================================================= 부품 ===== */

{
  const SW = [
    ['bg', '#FFFFFF', '#121A21'],
    ['tint', '#F4F6F9', '#1A242D'],
    ['line', '#E3E8EF', '#2A3641'],
    ['lip', '#D3DAE3', '#0A1015'],
    ['ink', '#1B2430', '#EEF3F7'],
    ['ink-2', '#4D5866', '#B3BEC9'],
    ['ink-3', '#687282', '#8A96A3'],
    ['blue', '#1A87E6', '#3AA8FF'],
    ['blue-lip', '#1268B8', '#1C79C2'],
    ['blue-soft', '#E3F1FD', '#17324A'],
    ['green', '#20A345', '#3FD068'],
    ['green-lip', '#178035', '#24963F'],
    ['green-soft', '#E4F6E9', '#173A24'],
    ['green-ink', '#198038', '#5EDB80'],
    ['red', '#EB3F3F', '#FF6467'],
    ['red-lip', '#C22C2C', '#C9383B'],
    ['red-soft', '#FDE7E7', '#3D1E21'],
    ['red-ink', '#CF2E2E', '#FF8587'],
    ['yellow', '#FFC329', '#FFCC40'],
    ['yellow-lip', '#E0A100', '#C99A14'],
    ['yellow-soft', '#FFF4D1', '#3A3016'],
    ['grape', '#9457F5', '#B48CFF'],
    ['grape-lip', '#7438D6', '#8357E0'],
    ['grape-soft', '#F1E9FE', '#2C2347'],
    ['orange', '#FF9A1F', '#FFAA45'],
    ['orange-lip', '#E07B00', '#D07A10'],
    ['orange-soft', '#FFEFD9', '#3B2A14'],
  ]
  $('#swatches').innerHTML =
    SW.map(
      ([n, l, d]) =>
        `<div class="sw"><span class="sw-chip" style="--c: var(--${n})"></span><div><p class="sw-name">--${n}</p><p class="sw-hex"><span class="lt">${l}</span><span class="dk">${d}</span></p></div></div>`,
    ).join('') +
    // Profile colors are the same in both themes; first letters are white.
    ['#6C7CF5', '#F0864A', '#2BB3A3', '#C766D6', '#E8A317', '#5AA9E6', '#E5739B', '#7E8A9A']
      .map(
        (hex, i) =>
          `<div class="sw"><span class="sw-chip av-chip" style="--c: var(--av-${i})">${'가나다라마바사아'[i]}</span><div><p class="sw-name">프로필 ${i + 1}</p><p class="sw-hex">${hex}</p></div></div>`,
      )
      .join('')

  for (const s of $$('.parts [data-seg]')) {
    if (s.classList.contains('seg-lg')) makeSeg(s)
    else
      s.addEventListener('click', (e) => {
        const b = e.target.closest('button')
        if (!b || b.getAttribute('aria-checked') === 'true') return
        for (const o of $$('button', s)) o.setAttribute('aria-checked', String(o === b))
        popFace(b)
      })
  }
  const tg = $('#part-toggle')
  tg.addEventListener('click', () =>
    tg.setAttribute('aria-checked', String(tg.getAttribute('aria-checked') !== 'true')),
  )

  const partBar = makeProgress($('.part-bar'), 14, 40)
  let partN = 14
  $('#part-progress-step').addEventListener('click', () => {
    partN = partN >= 40 ? 0 : partN + 1
    partBar.to(partN, partN !== 0)
  })

  const rows = $('#part-rows')
  rows.innerHTML = chanRow(byId.ch1) + chanRow(byId.ch7, true)
  rows.addEventListener('click', (e) => {
    const row = e.target.closest('.chan-row')
    if (row) flipRow(row)
  })

  const FACES = [
    ['base', '기본'],
    ['happy', '신남'],
    ['wave', '손 흔들기'],
    ['surprised', '놀람'],
    ['proud', '뿌듯'],
  ]
  $('#faces').innerHTML =
    FACES.map(
      ([f, label]) =>
        `<button type="button" class="face-cell" data-face-demo="${f}">${cherry({ size: 104, face: f })}<span>${label}</span></button>`,
    ).join('') +
    `<button type="button" class="face-cell ms-cell" data-face-demo="milestone"><span class="ms-sample">${cherry({ size: 72, face: 'happy' })}<span class="ms-bubble"><span class="ms-text">반 왔어요</span></span></span><span>이정표 말풍선</span></button>`
  $('#faces').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-face-demo]')
    if (!cell) return
    const svg = $('svg.cherry', cell)
    const f = cell.dataset.faceDemo
    if (f === 'base') blink(svg)
    else if (f === 'wave') wave(svg)
    else if (f === 'surprised')
      kick('pop', kickFor('pop', 0.1), (v) => (svg.style.scale = `${(1 + v).toFixed(4)}`))
    else if (f === 'milestone') {
      play(svg, [{ transform: 'translateY(40px)' }, { transform: 'none' }], 'hop')
      play(
        $('.ms-bubble', cell),
        [
          { opacity: 0, transform: 'scale(0.9)' },
          { opacity: 1, transform: 'none' },
        ],
        'pop',
        { delay: 160, fill: 'backwards' },
      )
    } else hop(svg, 14)
  })
}

/* ================================================ entrance & replay ===== */

hydrateIcons()

const ON_ENTER = {
  's-welcome': () => setTimeout(runDemo, 500),
  's-home': () => rolls['home-subs'].to(totals.subs, { from: 0 }),
  's-plan': () => {
    b1.set(0)
    b2.set(0)
    b3.set(0)
    drawRatio()
    setTimeout(() => setRatio(true), 240)
    rolls['plan-sift'].to(planCounts().sift, { from: 0 })
  },
  's-deck': () => {
    deckBar.to(0, false)
    setTimeout(() => deckBar.to(hud.done), 260)
  },
  's-result': () => {},
  's-insights': () => {},
}

function enterFrame(fig) {
  fig.classList.remove('pre')
  if (STATIC) return
  const items = $$('[data-enter]', fig).slice(0, 6)
  items.forEach((el, i) => {
    const kf = reduced()
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ]
    el.animate(kf, { duration: 220, easing: EASE_OUT, delay: i * 40, fill: 'backwards' })
  })
  ON_ENTER[fig.id]?.()
}

/* Moments that wait until their own element is in view. */
const MOMENTS = [
  [$('#sieve'), () => playSieve()],
  [$('#streak'), () => playStreak()],
  [$('.ins-stats'), () => playStats()],
  [$('#months'), () => playMonths()],
  [$('#podium'), () => playTop()],
]

let frameIO = null
let momentIO = null
function arm() {
  frameIO?.disconnect()
  momentIO?.disconnect()
  frameIO = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          frameIO.unobserve(e.target)
          enterFrame(e.target)
        }
    },
    { threshold: 0.2 },
  )
  momentIO = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          momentIO.unobserve(e.target)
          MOMENTS.find(([el]) => el === e.target)?.[1]()
        }
    },
    { threshold: 0.6 },
  )
  for (const fig of $$('.screens > .phone')) {
    fig.classList.add('pre')
    frameIO.observe(fig)
  }
  for (const [el] of MOMENTS) momentIO.observe(el)
}

function showFinal() {
  sieveFinal()
  peekY.set(0)
  setRatio(false)
}

/** Start states for the moments that play when their element scrolls into view. */
function waitForMoments() {
  sieveStart()
  rolls['res-keep'].snap(0)
  rolls['res-unsub'].snap(0)
  rolls.streak.snap(0)
  rolls['streak-now'].snap(0)
  for (const k of ['ins-total', 'ins-perday', 'ins-share', 'ins-hours']) rolls[k].snap(0)
  for (const id of ['#months', '#podium', '#top-list', '#streak-days'])
    $(id).classList.add('is-waiting')
}

if (STATIC) {
  showFinal()
} else {
  setRatio(false)
  waitForMoments()
  arm()
}

$('[data-replay]').addEventListener('click', () => {
  if (STATIC) return
  resetWelcome()
  resetPlan()
  resetDeck()
  resetResult()
  waitForMoments()
  arm()
})

// For the board's own checks (Playwright).
window.__a = { mainDeck, welDeck, hud, milestone, playSieve }

/**
 * C안 · 통통 블록 board: theme, entrance on scroll, replay, the colour-field screen transition
 * from the home tiles, and the parts section.
 *
 *   ?theme=dark  start in dark
 *   ?static=1    every final state at once: no entrance, no rolling numbers, no demo autoplay
 */
import { reducedMotion, springAnimate } from '../shared/spring.js'
import {
  AVATAR,
  EASE_OUT,
  EASE_REVEAL,
  GRAVITY,
  Odometer,
  SP,
  WAVE_STEP,
  blink,
  dropIn,
  eyeBlock,
  h,
  installPressEasing,
  paintBlock,
  pop,
  sinkInto,
  squash,
  throwBlock,
} from './blocks.js'
import { buildDeck } from './deck-screen.js'
import { icon } from './icons.js'
import {
  avatar,
  buildHome,
  buildInsights,
  buildPlan,
  buildResult,
  buildWelcome,
  rel,
} from './screens.js'
import { byId } from '../shared/data.js'

const params = new URLSearchParams(location.search)
const STATIC = params.get('static') === '1'

/* ---------------------------------------------------------------------------------------- */
/* Theme                                                                                     */

function setTheme(t) {
  document.documentElement.dataset.theme = t
  for (const b of document.querySelectorAll('[data-theme-set]'))
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === t))
}
setTheme(params.get('theme') === 'dark' ? 'dark' : 'light')
for (const b of document.querySelectorAll('[data-theme-set]'))
  b.addEventListener('click', () => setTheme(b.dataset.themeSet))

installPressEasing()

/* ---------------------------------------------------------------------------------------- */
/* Screens                                                                                   */

const BUILDERS = {
  welcome: buildWelcome,
  home: buildHome,
  plan: buildPlan,
  deck: buildDeck,
  result: buildResult,
  insights: buildInsights,
}

/** Home tiles open the next screen: the tile colour grows as a circle from the press point. */
function openReveal(frame, fx, kind, color, event, source) {
  if (frame.querySelector('.reveal')) return
  const fr = frame.getBoundingClientRect()
  const sr = source.getBoundingClientRect()
  const fromPointer = event && event.detail > 0 && event.clientX
  const x = (fromPointer ? event.clientX : sr.left + sr.width / 2) - fr.left
  const y = (fromPointer ? event.clientY : sr.top + sr.height / 2) - fr.top
  const R = Math.ceil(Math.hypot(Math.max(x, fr.width - x), Math.max(y, fr.height - y)))
  const circle = (r) => `circle(${r}px at ${x}px ${y}px)`
  const rv = h('div.reveal', { style: { '--rv': color } })
  const scr = h('div.reveal-screen')
  frame.append(rv)

  async function close() {
    await scr.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 160,
      easing: EASE_OUT,
      fill: 'forwards',
    }).finished
    scr.remove()
    if (reducedMotion()) {
      await rv.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' })
        .finished
    } else {
      await rv.animate([{ clipPath: circle(R) }, { clipPath: circle(0) }], {
        duration: 380,
        easing: EASE_REVEAL,
        fill: 'forwards',
      }).finished
    }
    rv.remove()
  }
  BUILDERS[kind](scr, { static: true, frame, fx, onBack: close })

  const grow = reducedMotion()
    ? (rv.style.setProperty('clip-path', 'none'),
      rv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'forwards' }))
    : rv.animate([{ clipPath: circle(0) }, { clipPath: circle(R) }], {
        duration: 380,
        easing: EASE_REVEAL,
        fill: 'forwards',
      })
  grow.finished.then(() => {
    frame.append(scr)
    scr.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reducedMotion() ? 150 : 220,
      easing: EASE_OUT,
    })
  })
}

const screens = []
for (const el of document.querySelectorAll('.screen[data-screen]')) {
  const frame = el.closest('.phone-frame')
  const fig = el.closest('figure')
  const fx = h('div.fx-layer', { 'aria-hidden': 'true' })
  frame.append(fx)
  const ctx = {
    static: STATIC,
    frame,
    fx,
    onBack: () => {},
    open: (kind, color, event, source) => openReveal(frame, fx, kind, color, event, source),
  }
  const api = BUILDERS[el.dataset.screen](el, ctx)
  screens.push({ fig, frame, api, visible: false, played: STATIC })
}

if (!STATIC) {
  for (const s of screens) s.api.prepare()
  const byFrame = new Map(screens.map((s) => [s.frame, s]))
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = byFrame.get(e.target)
        // Tall frames count as visible once their first screenful is in view.
        const need = Math.min(e.boundingClientRect.height, 844) * 0.45
        s.visible = e.isIntersecting && e.intersectionRect.height >= need
        if (s.visible && !s.played) {
          s.played = true
          s.api.enter()
        }
      }
    },
    { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
  )
  for (const s of screens) io.observe(s.frame)
}

document.querySelector('[data-replay]')?.addEventListener('click', () => {
  for (const s of screens) {
    s.api.prepare()
    s.played = false
    if (s.visible || STATIC) {
      s.played = true
      s.api.enter()
    }
  }
  replayParts()
})

/* ---------------------------------------------------------------------------------------- */
/* Parts                                                                                     */

const parts = document.getElementById('parts')
const partReplays = []
const replayParts = () => partReplays.forEach((f) => f())

function part(title, ...kids) {
  const p = h('article.part', h('h3.t-sub', title), ...kids)
  parts.append(p)
  return p
}

// Palette
const TOKENS = [
  ['--bg', '바탕', '#F4F5F7', '#0E1218'],
  ['--paper', '종이', '#FFFFFF', '#171C25'],
  ['--raised', '수치 칸', '#EBEDF1', '#212734'],
  ['--ink', '본문', '#10151F', '#F2F4F8'],
  ['--ink-2', '보조 글', '#3D4554', '#BCC3CF'],
  ['--ink-3', '메타', '#5F6673', '#8B93A1'],
  ['--cobalt', '코발트', '#2F5BFF', '#4D74FF'],
  ['--cobalt-deep', '코발트 진하게', '#2448E0', '#3A5FE8'],
  ['--mint', '민트 · 유지', '#1FC28F', '#2DD69F'],
  ['--mint-ink', '유지 글자', '#087A54', '#5BE3B6'],
  ['--tomato', '토마토 · 구독 취소', '#FF5B3A', '#FF6E50'],
  ['--tomato-ink', '구독 취소 글자', '#C4361B', '#FF8F78'],
  ['--sun', '해바라기 · 나중에', '#FFC92E', '#FFD04A'],
  ['--sky', '하늘 · 통계', '#5CC8FF', '#6FD0FF'],
]
part(
  '색 · 라이트 / 다크',
  h(
    'div.swatches',
    TOKENS.map(([, name, light, dark]) =>
      h(
        'div.sw',
        h(
          'div.sw-chip',
          { 'aria-hidden': 'true' },
          h('i', { style: { background: light } }),
          h('i', { style: { background: dark } }),
        ),
        h('b', name),
        h('span', `${light} · ${dark}`),
      ),
    ),
  ),
  h('p.t-small.muted', '프로필 8색 (첫 글자 흰색, 두 테마 같음)'),
  h(
    'div.swatches',
    AVATAR.map((c, i) =>
      h(
        'div.sw',
        h('div.sw-chip.sw-av', { 'aria-hidden': 'true', style: { background: c } }, String(i + 1)),
        h('b', `프로필 ${i + 1}`),
        h('span', c),
      ),
    ),
  ),
).classList.add('part-wide')

// Type
part(
  '글자 · Pretendard 하나',
  h(
    'div.specimen',
    h(
      'div',
      h('span.t-score', '40'),
      h('small', '점수판 숫자 800 · 120/0.9 · -0.05em · tabular-nums'),
    ),
    h('div', h('span.t-hero', '넘겨서 정리해요'), h('small', '첫 화면 제목 800 · 44/1.05')),
    h('div', h('span.t-title', '어떻게 정리할까요?'), h('small', '화면 제목 800 · 30/1.15')),
    h('div', h('span.t-sub', '1년 동안 많이 본 채널'), h('small', '소제목 750 · 20/1.3')),
    h(
      'div',
      h('span.t-body', '시청 기록으로 채널마다 얼마나 봤는지 알려 드려요.'),
      h('small', '본문 500 · 17/1.55'),
    ),
    h('div', h('span.t-label', '구독 취소 추천'), h('small', '라벨 700 · 15/1.4, 버튼 800 · 18')),
    h(
      'div',
      h('span.t-small', '시청 기록은 이 기기에서만 열어요'),
      h('small', '작은 글 600 · 14/1.45'),
    ),
  ),
)

// Buttons, with a working bin row
{
  const fxp = h('div.fx-layer', { 'aria-hidden': 'true' })
  const counts = { left: new Odometer(3), right: new Odometer(3) }
  const mk = (dir) =>
    h(
      `button.bin.${dir === 'left' ? 'bin-unsub' : 'bin-keep'}`,
      { type: 'button' },
      h(
        'span.bin-face',
        icon(dir === 'left' ? 'x' : 'check', 24),
        h('span', dir === 'left' ? '구독 취소' : '유지'),
      ),
      h('span.bin-count', counts[dir].el),
    )
  const bins = { left: mk('left'), right: mk('right') }
  for (const dir of ['left', 'right']) {
    bins[dir].addEventListener('click', () => {
      const face = bins[dir].querySelector('.bin-face')
      const to = rel(fxp, face, 0.5, 0.2)
      throwBlock(fxp, {
        from: { x: to.x + (dir === 'left' ? 40 : -40), y: to.y - 90 },
        to,
        size: 28,
        color: AVATAR[(counts.left.target + counts.right.target) % 8],
        lift: 24,
        onLand(el) {
          sinkInto(el)
          squash(face, { amount: 'bin' })
          void counts[dir].set(counts[dir].target + 1)
        },
      })
    })
  }
  const p = part(
    '버튼 · 눌러 보세요',
    h(
      'div.part-row',
      h('button.btn.btn-primary', { type: 'button' }, '카드 8장 넘기기'),
      h('button.btn.btn-raised', { type: 'button' }, icon('external', 22), '하나씩 직접 열기'),
    ),
    h(
      'div.part-row',
      h('button.btn.btn-tomato.btn-block', { type: 'button' }, 'YouTube에서 12개 구독 취소하기'),
    ),
    h(
      'div.eb-shelf.on-cob.on-cobalt',
      h('button.btn.btn-white', { type: 'button' }, '시작하기'),
      h('button.lang.press', { type: 'button' }, icon('globe', 20), '한국어'),
    ),
    h('p.t-small.muted', '통 버튼은 누르면 블록이 떨어져요'),
    h('div.part-row-bins', bins.left, bins.right),
  )
  p.style.position = 'relative'
  p.append(fxp)
}

// Segmented + toggle
{
  const seg = h(
    'div.seg',
    { role: 'group', 'aria-label': '정리 방식' },
    ['추천', '전부 넘기기', '직접 설정'].map((t, i) =>
      h('button', { type: 'button', 'aria-pressed': String(i === 0) }, t),
    ),
  )
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    for (const x of seg.children) x.setAttribute('aria-pressed', String(x === b))
  })
  const dseg = h(
    'div.seg.dseg',
    { role: 'group', 'aria-label': '분류 선택' },
    [
      ['unsub', '구독 취소'],
      ['sift', '직접'],
      ['keep', '유지'],
    ].map(([v, t]) =>
      h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === 'unsub') }, t),
    ),
  )
  dseg.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    for (const x of dseg.children) x.setAttribute('aria-pressed', String(x === b))
  })
  const toggle = (label, on) => {
    const t = h(
      'button.toggle',
      { type: 'button', role: 'switch', 'aria-checked': String(on) },
      h('span', label),
      h('span.switch', h('i')),
    )
    t.addEventListener('click', () =>
      t.setAttribute('aria-checked', String(t.getAttribute('aria-checked') !== 'true')),
    )
    return t
  }
  part(
    '세 갈래 선택 · 토글',
    seg,
    dseg,
    h('div.plist', toggle('결정할 때 진동', true), toggle('카드 순서 섞기', false)),
  )
}

// Progress + milestone
{
  const DONE = [
    'unsub',
    'keep',
    'keep',
    'unsub',
    'keep',
    'unsub',
    'keep',
    'skip',
    'keep',
    'unsub',
    'keep',
    'keep',
    'unsub',
    'keep',
  ]
  const cells = Array.from({ length: 40 }, (_, i) =>
    h('i.cell', DONE[i] ? { 'data-d': DONE[i] } : {}),
  )
  const host = h('div.milestone', h('div.cells', cells))
  const btn = h('button.btn.btn-raised', { type: 'button' }, '이정표 보기')
  let toast = null
  btn.addEventListener('click', () => {
    cells.forEach((c, i) => {
      if (i < 20) c.dataset.d = c.dataset.d || 'keep'
      pop(c, { from: 'scale(1, 1.8)', delay: i * WAVE_STEP })
    })
    toast?.remove()
    toast = h('p.toast', { role: 'status' }, '반 왔어요')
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
    setTimeout(
      () =>
        t
          .animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 200,
            easing: EASE_OUT,
            fill: 'forwards',
          })
          .finished.then(() => t.remove()),
      1600,
    )
  })
  part(
    '진행 칸 40개',
    host,
    h('p.t-small.muted', '절반에서 칸 전체가 왼쪽부터 25ms 간격으로 한 번 튀어요'),
    h('div', btn),
  )
}

// List rows
{
  const c = byId.ch11
  const mark = eyeBlock({ size: 28, color: 'var(--tomato)' })
  const row = h(
    'button.prow.rrow',
    { type: 'button', 'aria-pressed': 'false' },
    avatar(c, 40),
    h('span.rrow-text', h('b', c.name), h('small', `지난 1년 ${c.w365}회`)),
    mark,
  )
  row.addEventListener('click', () => {
    const on = row.getAttribute('aria-pressed') !== 'true'
    row.setAttribute('aria-pressed', String(on))
    paintBlock(mark, on ? 'var(--mint)' : 'var(--tomato)')
    squash(mark)
    blink(mark, 60)
  })
  part(
    '목록 행',
    h(
      'div.plist',
      h(
        'button.prow',
        { type: 'button' },
        icon('upload', 22),
        h('span', '다른 파일 불러오기'),
        icon('chevron-right', 20),
      ),
      h(
        'button.prow',
        { type: 'button' },
        icon('copy', 22),
        h('span', '링크 목록 복사'),
        icon('chevron-right', 20),
      ),
      row,
    ),
    h('p.t-small.muted', '마지막 행을 누르면 유지로 바뀌어요'),
  )
}

// Eye blocks
{
  const SIZES = [
    [20, 'var(--tomato)'],
    [28, 'var(--mint)'],
    [40, 'var(--sun)'],
    [56, 'var(--sky)'],
    [40, 'var(--cobalt)', true],
  ]
  const shelf = h('button.eb-shelf', { type: 'button', 'aria-label': '눈 블록 깜빡이기' })
  const blocks = SIZES.map(([s, c, white]) => eyeBlock({ size: s, color: c, white }))
  const onCob = [
    [28, '#FFFFFF'],
    [36, '#FFFFFF'],
    [36, 'var(--sun)'],
  ].map(([s, c]) => eyeBlock({ size: s, color: c }))
  const cobShelf = h(
    'button.eb-shelf.on-cob',
    { type: 'button', 'aria-label': '눈 블록 깜빡이기' },
    onCob,
  )
  shelf.append(...blocks)
  const all = [...blocks, ...onCob]
  // A tap on a shelf squashes and blinks its blocks, left to right.
  for (const [el, list] of [
    [shelf, blocks],
    [cobShelf, onCob],
  ]) {
    el.addEventListener('click', () =>
      list.forEach((b, i) => {
        squash(b, { delay: i * 40 })
        blink(b, 60 + i * 40)
      }),
    )
  }
  const geometry = eyeBlock({ size: 120, color: 'var(--mint)' })
  const dropBtn = h('button.btn.btn-raised', { type: 'button' }, '떨어뜨리기')
  const blinkBtn = h('button.btn.btn-raised', { type: 'button' }, '깜빡이기')
  const drop = () => all.forEach((b, i) => void dropIn(b, { height: 140, delay: i * 40 }))
  dropBtn.addEventListener('click', drop)
  blinkBtn.addEventListener('click', () => [...all, geometry].forEach((b) => blink(b)))
  partReplays.push(drop)
  part(
    '눈 블록',
    shelf,
    cobShelf,
    h(
      'p.t-small.muted',
      '선반을 누르면 블록이 찌그러졌다 펴지며 한 번 깜빡여요. 16px보다 작은 블록에는 눈이 없어요.',
    ),
    h('div.part-row', dropBtn, blinkBtn),
    h(
      'div.part-row',
      geometry,
      h(
        'dl.spec-list',
        h('dt', '반경'),
        h('dd', h('b', '변의 30%')),
        h('dt', '눈 지름'),
        h('dd', h('b', '변의 14%')),
        h('dt', '눈 사이'),
        h('dd', h('b', '변의 28%')),
        h('dt', '눈 높이'),
        h('dd', h('b', '위에서 40%')),
        h('dt', '깜빡임'),
        h('dd', h('b', 'scaleY(0.1) 90ms')),
        h('dt', '착지'),
        h('dd', h('b', 'scale(1.15, 0.8) → 1')),
      ),
    ),
  )
}

// Motion table
part(
  '움직임',
  h(
    'dl.spec-list',
    Object.entries(SP).flatMap(([k, v]) => [
      h('dt', k),
      h('dd', h('b', `${v.dampingRatio} / ${v.response}`)),
    ]),
    h('dt', '중력'),
    h('dd', h('b', `${GRAVITY}px/s²`)),
    h('dt', '물결'),
    h('dd', h('b', `${WAVE_STEP}ms 간격`)),
    h('dt', '누름'),
    h('dd', h('b', 'scale(0.96) 80ms')),
    h('dt', '화면 전환'),
    h('dd', h('b', 'circle() 380ms')),
  ),
)

if (!STATIC) {
  // The parts shelf drops once when it first scrolls into view.
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect()
      replayParts()
    }
  })
  const shelf = parts.querySelector('.eb-shelf:not(.on-cob)')
  if (shelf) io.observe(shelf)
}

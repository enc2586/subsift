/**
 * B안 · 말랑 스티커: the drawn pieces. Expression stickers (유지 / 구독 취소 / 나중에), the
 * praise stamp, avatar and number stickers, tape, and icon references. Everything returns markup
 * strings or elements built from trusted constants; channel names go in through textContent only.
 */

/** Sticker ink is the same in both themes: stickers are physical things on the page. */
export const STICKER_INK = '#1D2742'
export const AVATAR = [
  '#BFD9FF',
  '#FFE7A0',
  '#FFD3C7',
  '#E0D7FF',
  '#D2F1F7',
  '#FFDDEB',
  '#DDEBD2',
  '#E6E9EF',
]
const KEEP = '#34D39A'
const UNSUB = '#FF7A6B'
const LATER = '#FFD34D'
const CHEEK = '#FF9FB0'

const VB_W = 120

/** Deterministic angle in [-max, max] from a string, so a sticker always sits the same way. */
export function tilt(key, max = 6) {
  let h = 2166136261
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const u = ((h >>> 0) % 1000) / 999
  return Math.round((u * 2 - 1) * max * 10) / 10
}

function crescent(c1, r1, c2, r2) {
  const dx = c2[0] - c1[0]
  const dy = c2[1] - c1[1]
  const d = Math.hypot(dx, dy)
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
  const h = Math.sqrt(r1 * r1 - a * a)
  const px = c1[0] + (a * dx) / d
  const py = c1[1] + (a * dy) / d
  const ox = (-dy / d) * h
  const oy = (dx / d) * h
  const p1 = [px + ox, py + oy]
  const p2 = [px - ox, py - oy]
  const f = (p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`
  // Outer arc the long way round, then back along the bite.
  return `M${f(p2)} A${r1} ${r1} 0 1 0 ${f(p1)} A${r2} ${r2} 0 0 1 ${f(p2)} Z`
}

const SHAPES = {
  keep: {
    color: KEEP,
    label: '유지',
    labelSize: 21,
    body: 'M60 6C83 6 100 8 103.5 26C106.5 42 105.5 59 99.5 70C93 81 77 81.5 60 81.5C43 81.5 27 81 20.5 70C14.5 59 13.5 42 16.5 26C20 8 37 6 60 6Z',
    extras: [
      // Heart hanging over the top-right edge.
      {
        d: 'M0 6C-6.5 1.5-9 -2.5-6.8-5.8C-4.6-8.8-1-7.9 0-4.8C1-7.9 4.6-8.8 6.8-5.8C9-2.5 6.5 1.5 0 6Z',
        fill: UNSUB,
        at: 'translate(101 13) rotate(14)',
      },
    ],
    face: `
      <ellipse cx="48" cy="38" rx="4.4" ry="6.2" fill="${STICKER_INK}"/>
      <ellipse cx="72" cy="38" rx="4.4" ry="6.2" fill="${STICKER_INK}"/>
      <ellipse cx="36.5" cy="50.5" rx="6.2" ry="3.8" fill="${CHEEK}"/>
      <ellipse cx="83.5" cy="50.5" rx="6.2" ry="3.8" fill="${CHEEK}"/>
      <path d="M51.5 50.5Q60 59 68.5 50.5" fill="none" stroke="${STICKER_INK}" stroke-width="4" stroke-linecap="round"/>`,
  },
  unsub: {
    color: UNSUB,
    label: '구독 취소',
    labelSize: 19,
    body: 'M55 7.5C76.5 7 92 22 91.5 43.5C91 64.5 75.5 80.5 54.5 80C33.5 79.5 17 65 17.5 43.5C18 22.5 33.5 8 55 7.5Z',
    extras: [{ circle: [99, 31, 9], fill: UNSUB }],
    lines: ['M106.5 16.5Q111.5 20.5 112 27', 'M109.5 8Q119 14 118.5 27'],
    face: `
      <path d="M38 42Q43 34.5 48 42M60 42Q65 34.5 70 42" fill="none" stroke="${STICKER_INK}" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
      <ellipse cx="34" cy="52" rx="6" ry="3.6" fill="${CHEEK}"/>
      <ellipse cx="74" cy="52" rx="6" ry="3.6" fill="${CHEEK}"/>
      <path d="M47.5 52.5Q54 59.5 60.5 52.5" fill="none" stroke="${STICKER_INK}" stroke-width="3.8" stroke-linecap="round"/>`,
  },
  later: {
    color: LATER,
    label: '나중에',
    labelSize: 21,
    body: crescent([56, 44], 37, [82, 21], 27),
    lines: ['M84 38.5h8.5l-8.5 9h8.5', 'M97.5 21h11l-11 12h11'],
    face: `
      <path d="M27.5 50.5h8.5M45 50.5h8.5" fill="none" stroke="${STICKER_INK}" stroke-width="3.8" stroke-linecap="round"/>
      <ellipse cx="27" cy="59" rx="5.4" ry="3.3" fill="${CHEEK}"/>
      <ellipse cx="55" cy="59" rx="5.4" ry="3.3" fill="${CHEEK}"/>
      <path d="M37.5 60.5Q40.75 64 44 60.5" fill="none" stroke="${STICKER_INK}" stroke-width="3.4" stroke-linecap="round"/>`,
  },
}

/** Width in px of the white die-cut edge for a sticker of `size` px. */
export const edgeFor = (size) => (size >= 48 ? 4 : 3)

/**
 * An expression sticker as SVG markup. `size` is the rendered width in px; the white edge stays
 * 4px at any size. The lifted-shadow copy (`.xs-lift`) is a separate SVG under the art so a lift
 * only changes that layer's opacity.
 */
export function expression(kind, size = 120, { label: withLabel = true } = {}) {
  const s = withLabel ? SHAPES[kind] : { ...SHAPES[kind], label: '' }
  const k = VB_W / size
  const edge = edgeFor(size) * 2 * k
  const backing = [
    `<path d="${s.body}"/>`,
    ...(s.extras ?? []).map((e) =>
      e.circle
        ? `<circle cx="${e.circle[0]}" cy="${e.circle[1]}" r="${e.circle[2]}"/>`
        : `<path d="${e.d}" transform="${e.at}"/>`,
    ),
  ].join('')
  const lineBacking = (s.lines ?? [])
    .map((d) => `<path d="${d}" fill="none" stroke-width="${3.4 + edge}"/>`)
    .join('')
  const label = (fill, stroke, w) =>
    `<text x="60" y="100" text-anchor="middle" font-size="${s.labelSize}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" paint-order="stroke">${s.label}</text>`
  const silhouette = `
    <g fill="currentColor" stroke="currentColor" stroke-width="${edge}" stroke-linejoin="round" stroke-linecap="round">${backing}${lineBacking}</g>
    ${label('currentColor', 'currentColor', edge + 2 * k)}`
  const art = `
    <g fill="var(--outline)" stroke="var(--outline)" stroke-width="${edge}" stroke-linejoin="round" stroke-linecap="round">${backing}${lineBacking}</g>
    ${label('var(--outline)', 'var(--outline)', edge + 2 * k)}
    <path d="${s.body}" fill="${s.color}"/>
    ${(s.extras ?? [])
      .map((e) =>
        e.circle
          ? `<circle cx="${e.circle[0]}" cy="${e.circle[1]}" r="${e.circle[2]}" fill="${e.fill}" stroke="var(--outline)" stroke-width="${2.5 * k}"/>`
          : `<path d="${e.d}" transform="${e.at}" fill="${e.fill}" stroke="var(--outline)" stroke-width="${2.5 * k}" stroke-linejoin="round"/>`,
      )
      .join('')}
    ${(s.lines ?? [])
      .map(
        (d) =>
          `<path d="${d}" fill="none" stroke="${STICKER_INK}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
      .join('')}
    ${s.face}
    ${label(STICKER_INK, 'none', 0)}`
  // Without the label the sticker is cropped to the character (logo, small marks).
  const vbH = withLabel ? 104 : 88
  const h = Math.round((size * vbH) / 120)
  const vb = `0 0 120 ${vbH}`
  return `<span class="xs xs-${kind}" style="--w:${size}px;--h:${h}px" aria-hidden="true"><svg class="xs-lift" viewBox="${vb}" width="${size}" height="${h}">${silhouette}</svg><svg class="xs-art" viewBox="${vb}" width="${size}" height="${h}">${art}</svg></span>`
}

/** The praise stamp for the streak board: a scalloped coral flower with a check. */
export function flowerStamp() {
  const n = 10
  const R = 13
  const r = 2.9
  let d = ''
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2
    const a1 = ((i + 1) / n) * Math.PI * 2
    const p0 = [16 + R * Math.cos(a0), 16 + R * Math.sin(a0)]
    const p1 = [16 + R * Math.cos(a1), 16 + R * Math.sin(a1)]
    if (i === 0) d += `M${p0[0].toFixed(2)} ${p0[1].toFixed(2)}`
    d += `A${r} ${r} 0 0 1 ${p1[0].toFixed(2)} ${p1[1].toFixed(2)}`
  }
  return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${d}Z" fill="${UNSUB}"/><path d="M10.5 16.5l3.6 3.6 7.4-7.6" fill="none" stroke="${STICKER_INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

/** `<svg>` that points at a symbol in the page's icon sprite. */
export const icon = (name, cls = '') =>
  `<svg class="i ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`

/** An avatar sticker element (circle, white die-cut edge, first letter). */
export function avatar(ch, size = 56, { angle = tilt(ch.id, 5), tag = 'span' } = {}) {
  const el = document.createElement(tag)
  el.className = 'av'
  el.style.setProperty('--size', `${size}px`)
  el.style.setProperty('--edge', `${edgeFor(size)}px`)
  el.style.setProperty('--bg', AVATAR[ch.tone % AVATAR.length])
  el.style.rotate = `${angle}deg`
  const letter = document.createElement('span')
  letter.className = 'av-letter'
  letter.textContent = ch.initial
  el.append(letter)
  return el
}

/** Tape piece. `tone` is one of the tape tokens in board.css. */
export function tape(tone, { angle = 0, cls = '', text = '' } = {}) {
  const el = document.createElement('span')
  el.className = `tape tape-${tone} ${cls}`.trim()
  el.style.rotate = `${angle}deg`
  el.setAttribute('aria-hidden', text ? 'false' : 'true')
  if (text) {
    const t = document.createElement('span')
    t.className = 'tape-text'
    t.textContent = text
    el.append(t)
  }
  return el
}

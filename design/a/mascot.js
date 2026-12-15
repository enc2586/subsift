/**
 * 체리: a sieve with a face. Drawn only with circles, half circles and rounded rectangles on a
 * 120 grid (DESIGN.md "체리"). Faces: base · happy (신남) · wave (손 흔들기) · surprised (놀람) ·
 * proud (뿌듯). The face is a data attribute, so changing it is instant; CSS shows the parts.
 */
import { EASE_IN_OUT, STATIC, kick, kickFor, reduced } from './motion.js'

let defsDone = false
function ensureDefs() {
  if (defsDone) return
  defsDone = true
  // One shared mesh pattern. userSpaceOnUse on a 120 grid puts a dot exactly on the center (60).
  document.body.insertAdjacentHTML(
    'afterbegin',
    '<svg class="cherry-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>' +
      '<pattern id="cherry-dots" patternUnits="userSpaceOnUse" width="8" height="8">' +
      '<circle class="c-dot" cx="4" cy="4" r="1.4"/></pattern></defs></svg>',
  )
}

const FACE_PARTS = `
  <g class="c-cheeks"><ellipse class="c-cheek" cx="34" cy="70" rx="6" ry="3.5"/><ellipse class="c-cheek" cx="86" cy="70" rx="6" ry="3.5"/></g>
  <g class="e-open" data-on="base wave surprised">
    <ellipse class="c-white" cx="45" cy="56" rx="10" ry="12"/><ellipse class="c-white" cx="75" cy="56" rx="10" ry="12"/>
    <circle class="c-pupil" cx="46" cy="58" r="5.5"/><circle class="c-pupil" cx="76" cy="58" r="5.5"/>
    <circle class="c-white" cx="44.2" cy="55.8" r="1.8"/><circle class="c-white" cx="74.2" cy="55.8" r="1.8"/>
  </g>
  <g class="e-happy c-line" data-on="happy"><path d="M37.5 59 Q45 49 52.5 59"/><path d="M67.5 59 Q75 49 82.5 59"/></g>
  <g class="e-closed c-line" data-on="proud"><path d="M37.5 55 Q45 62.5 52.5 55"/><path d="M67.5 55 Q75 62.5 82.5 55"/></g>
  <path class="m-smile c-line" data-on="base wave" d="M53 70 Q60 77 67 70"/>
  <g class="m-d" data-on="happy"><path class="c-mouth" d="M50.5 68 H69.5 A9.5 9.5 0 0 1 50.5 68 Z"/><path class="c-tongue" d="M54 75 Q60 70.5 66 75 A9.5 9.5 0 0 1 54 75 Z"/></g>
  <ellipse class="m-o c-mouth" data-on="surprised" cx="60" cy="73" rx="4.5" ry="5.5"/>
  <path class="m-wide c-line" data-on="proud" d="M49.5 68 Q60 80 70.5 68"/>
`

const HANDS = `
  <g class="h-wave" data-on="wave"><circle class="c-lipfill" cx="105" cy="34" r="7"/><circle class="c-rimfill" cx="105" cy="31" r="7"/></g>
  <g class="h-up" data-on="proud">
    <circle class="c-lipfill" cx="16" cy="25" r="7"/><circle class="c-rimfill" cx="16" cy="22" r="7"/>
    <circle class="c-lipfill" cx="104" cy="25" r="7"/><circle class="c-rimfill" cx="104" cy="22" r="7"/>
  </g>
`

/**
 * Markup for 체리. `size` in px. The svg overflows its box a little on the right (the handle), so
 * place it with the circle in mind: the rim spans 10%–90% of the box.
 */
export function cherry({ size = 96, face = 'base', cls = '', label = '' } = {}) {
  ensureDefs()
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'
  return `<svg class="cherry${cls ? ` ${cls}` : ''}" data-face="${face}" width="${size}" height="${size}" viewBox="0 0 120 120" ${a11y} focusable="false">
  <g class="c-body">
    <rect class="c-lipfill" x="90" y="53" width="34" height="14" rx="7" transform="translate(0 4) rotate(18 60 60)"/>
    <rect class="c-rimfill" x="90" y="53" width="34" height="14" rx="7" transform="rotate(18 60 60)"/>
    <circle class="c-lipfill" cx="60" cy="64" r="48"/>
    <circle class="c-rimfill" cx="60" cy="60" r="48"/>
    <circle class="c-mesh" cx="60" cy="60" r="38"/>
    <circle cx="60" cy="60" r="38" fill="url(#cherry-dots)"/>
    ${FACE_PARTS}
  </g>
  ${HANDS}
</svg>`
}

export const setFace = (svg, face) => svg && svg.setAttribute('data-face', face)

/** One blink: eyes squash to 10% and back in 140ms. */
export function blink(svg) {
  const eyes = svg?.querySelector('.e-open')
  if (!eyes || reduced()) return
  eyes.animate(
    [
      { transform: 'scaleY(1)' },
      { transform: 'scaleY(0.1)', offset: 0.5 },
      { transform: 'scaleY(1)' },
    ],
    { duration: 140, easing: EASE_IN_OUT },
  )
}

/** The one loop in A안: a blink every 5–7s while `svg` is on screen. Returns stop(). */
export function blinkLoop(svg) {
  if (STATIC) return () => {}
  let timer = 0
  let visible = false
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
  })
  io.observe(svg)
  const next = () => {
    timer = setTimeout(
      () => {
        if (
          visible &&
          svg.getAttribute('data-face') !== 'happy' &&
          svg.getAttribute('data-face') !== 'proud'
        )
          blink(svg)
        next()
      },
      5000 + Math.random() * 2000,
    )
  }
  next()
  return () => {
    clearTimeout(timer)
    io.disconnect()
  }
}

/** 손 흔들기: one hand swings ±20° three times. Resolves when done. */
export function wave(svg) {
  setFace(svg, 'wave')
  const hand = svg?.querySelector('.h-wave')
  if (!hand || reduced()) return Promise.resolve()
  const a = (deg) => ({ transform: `rotate(${deg}deg)`, easing: EASE_IN_OUT })
  return hand.animate(
    [a(0), a(-20), a(20), a(-20), a(20), a(-20), a(20), { transform: 'rotate(0deg)' }],
    {
      duration: 140 * 7,
    },
  ).finished
}

/** Hop in place: a kick upward on the `hop` spring (DESIGN.md: 체리 깡충). */
export function hop(el, peak = 14) {
  if (!el) return Promise.resolve()
  return kick(
    'hop',
    -kickFor('hop', peak),
    (v) => {
      el.style.translate = `0 ${v.toFixed(2)}px`
    },
    0.05,
  )
}

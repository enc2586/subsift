// Shared app-icon artwork (64×64 grid) for make-icons.ts and make-og.ts.
// Glyph: a card deck seen at the moment of a swipe. Two cards wait underneath, the top card
// tilts and slides to the right, with short speed lines trailing behind it. Centered on (32 32).
export const RED = '#ff0000' // YouTube red
const PLAY_RED = '#ff4a4a' // slightly lighter than the background
const CARD = (cx: number, cy: number, deg: number, opacity: number, inner = '') =>
  `<g transform="rotate(${deg} ${cx} ${cy})"><rect x="${cx - 13}" y="${cy - 17}" width="26" height="34" rx="5" fill="#fff" opacity="${opacity}"/>${inner}</g>`
// Play triangle on the top card. Centroid sits slightly left of the card center to offset the optical illusion that makes a
// centered triangle look shifted right.
const PLAY = (cx: number, cy: number) =>
  `<path d="M${cx - 3.8} ${cy - 5.2}L${cx + 5.2} ${cy}L${cx - 3.8} ${cy + 5.2}z" fill="${PLAY_RED}" stroke="${PLAY_RED}" stroke-width="2" stroke-linejoin="round"/>`
export const GLYPH =
  '<g transform="translate(2 0)">' +
  CARD(25, 33, -12, 0.38) +
  CARD(28, 32.5, -5, 0.65) +
  CARD(37, 31, 13, 1, PLAY(37, 31)) +
  '<path d="M9 22h7M7 30h6M9 38h5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".7"/>' +
  '</g>'

/** Pure gesture math for the card deck. No DOM access, so it is unit-testable. */

import { project } from './spring'

export type SwipeDir = 'left' | 'right' | 'up'
/** Structurally identical to `Decision` in db.ts. */
export type SwipeDecision = 'keep' | 'unsub' | 'skip'

/** Movement (px) below which a press counts as a tap, not a drag. */
export const TAP_SLOP = 8
/** Fraction of card width (left/right) or height (up) that commits a swipe. */
export const COMMIT_RATIO = 0.3
/** Max card tilt in degrees. */
export const MAX_ROTATION = 15
/** Degrees of tilt per full card width of horizontal drag (before clamping). */
export const ROTATION_PER_WIDTH = 30
/** A quick flick (px/ms) commits even below the distance threshold... */
export const FLING_VELOCITY = 0.6
/** ...as long as it travelled at least this fraction of the card size. */
export const FLING_MIN_RATIO = 0.12

export const DECISION_OF: Record<SwipeDir, SwipeDecision> = {
  right: 'keep',
  left: 'unsub',
  up: 'skip',
}

export const DIR_OF: Record<SwipeDecision, SwipeDir> = {
  keep: 'right',
  unsub: 'left',
  skip: 'up',
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** True once the pointer has moved far enough that this is a drag rather than a tap. */
export function isDrag(dx: number, dy: number, slop = TAP_SLOP): boolean {
  return Math.hypot(dx, dy) >= slop
}

/** Tilt (deg) for a horizontal offset, proportional to dx and clamped to ±MAX_ROTATION. */
export function rotationFor(dx: number, width: number): number {
  if (width <= 0) return 0
  const r = clamp((dx / width) * ROTATION_PER_WIDTH, -MAX_ROTATION, MAX_ROTATION)
  return r === 0 ? 0 : r // normalise -0
}

/** Progress (0..∞) toward each direction's commit threshold; 1 = exactly at the threshold. */
export function progress(
  dx: number,
  dy: number,
  width: number,
  height: number,
): Record<SwipeDir, number> {
  const px = width > 0 ? Math.abs(dx) / (width * COMMIT_RATIO) : 0
  const py = height > 0 ? -dy / (height * COMMIT_RATIO) : 0
  return {
    right: dx > 0 ? px : 0,
    left: dx < 0 ? px : 0,
    up: Math.max(0, py),
  }
}

/** The direction the drag is leaning toward most (normalised by card size), or null. */
export function dominant(dx: number, dy: number, width: number, height: number): SwipeDir | null {
  const p = progress(dx, dy, width, height)
  const h: SwipeDir | null = p.right > 0 ? 'right' : p.left > 0 ? 'left' : null
  const hp = h ? p[h] : 0
  if (p.up > hp) return 'up'
  return h
}

/** An armed swipe disarms only below this progress, so a trembling finger on the line is quiet. */
export const DISARM_PROGRESS = 0.9

/**
 * The direction a drag has committed to *while still held*: the stamp is at full strength. Used
 * for the feedback at the threshold (`was` is the previous answer, for the hysteresis).
 */
export function armedDir(
  dx: number,
  dy: number,
  width: number,
  height: number,
  was: SwipeDir | null = null,
): SwipeDir | null {
  const d = dominant(dx, dy, width, height)
  if (!d) return null
  const p = progress(dx, dy, width, height)[d]
  if (was === d) return p >= DISARM_PROGRESS ? d : null
  return p >= 1 ? d : null
}

/** Stamp opacities (0..1). Only the dominant direction's stamp shows; full at the threshold. */
export function stampOpacity(
  dx: number,
  dy: number,
  width: number,
  height: number,
): Record<SwipeDir, number> {
  const out: Record<SwipeDir, number> = { left: 0, right: 0, up: 0 }
  const d = dominant(dx, dy, width, height)
  if (d) out[d] = clamp(progress(dx, dy, width, height)[d], 0, 1)
  return out
}

/**
 * Decide what a released drag means. Returns the committed direction, or null to spring back.
 * `vx`/`vy` (px/ms, optional) allow a quick flick to commit with less distance.
 */
export function resolveSwipe(
  dx: number,
  dy: number,
  width: number,
  height: number,
  vx = 0,
  vy = 0,
): SwipeDir | null {
  if (!isDrag(dx, dy)) return null
  const d = dominant(dx, dy, width, height)
  if (!d) return null
  const p = progress(dx, dy, width, height)[d]
  if (p > 1) return d
  // Fling: fast in the same direction and past a minimum distance.
  const minP = FLING_MIN_RATIO / COMMIT_RATIO
  if (p < minP) return null
  const v = d === 'right' ? vx : d === 'left' ? -vx : -vy
  return v >= FLING_VELOCITY ? d : null
}

/**
 * Deceleration for projecting a released card (Apple's "fast" rate): a 1000 px/s flick lands
 * about 100 px further on.
 */
export const SWIPE_DECELERATION = 0.99

/**
 * Decide what a released drag means from where the card is *going*, not where it is: the
 * release velocity (px/s) projects the resting point, and that point must pass the commit
 * threshold. A short fast flick commits; a long drag that stops or turns back does not.
 */
export function resolveRelease(
  dx: number,
  dy: number,
  vx: number,
  vy: number,
  width: number,
  height: number,
  rate = SWIPE_DECELERATION,
): SwipeDir | null {
  if (!isDrag(dx, dy)) return null
  const px = dx + project(vx, rate)
  const py = dy + project(vy, rate)
  const d = dominant(px, py, width, height)
  if (!d) return null
  return progress(px, py, width, height)[d] > 1 ? d : null
}

/**
 * Where the card should end up (translate offsets from its resting place) to be fully
 * off-screen in `dir`. Keeps the orthogonal offset from where the drag left it.
 */
export function flyOutOffset(
  dir: SwipeDir,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
  from: { dx: number; dy: number } = { dx: 0, dy: 0 },
): { x: number; y: number } {
  if (dir === 'up') return { x: from.dx, y: -(viewport.height + card.height) }
  const x = viewport.width / 2 + card.width * 1.2
  return { x: dir === 'right' ? x : -x, y: from.dy }
}

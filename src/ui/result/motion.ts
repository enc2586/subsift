import { cubicOut } from 'svelte/easing'
import { fade, scale } from 'svelte/transition'
import type { TransitionConfig } from 'svelte/transition'
import { ease, reduced } from '../../lib/motion'
import type { SpringName } from '../../lib/spring'
import { reducedMotion } from '../onboarding/motion.svelte'

/** A row or tile leaving a list: shrinks a little as it fades; reduced motion only fades. */
export function leave(node: Element): TransitionConfig {
  return reducedMotion.current
    ? fade(node, { duration: 120 })
    : scale(node, { start: 0.96, duration: 160, easing: cubicOut })
}

/** A profile settling at a point of the sift scene (px on the scene's own grid). */
export type Point = readonly [x: number, y: number]

/** `translate` for one axis, the other left at 0. */
const along = (axis: 'x' | 'y', v: number) => (axis === 'x' ? `${v}px 0` : `0 ${v}px`)

/** Puts an element at `v` on one axis, no animation. */
export function put(el: HTMLElement, axis: 'x' | 'y', v: number) {
  el.getAnimations().forEach((a) => a.cancel())
  el.style.translate = along(axis, v)
}

/**
 * Moves an element along one axis on a named spring (transform-free: it uses `translate`, so the
 * jiggle on the profile inside can use its own). `speed` is the start speed in px/s, positive
 * toward `to` on the axis (so a hop up from rest is a negative number on y). The element rests
 * at `to` afterwards; during `delay` it stays at `from`.
 */
export function glide(
  el: HTMLElement,
  axis: 'x' | 'y',
  from: number,
  to: number,
  name: SpringName,
  opts: { delay?: number; speed?: number } = {},
): Animation {
  el.style.translate = along(axis, to)
  const distance = to - from
  const velocity = opts.speed && distance !== 0 ? opts.speed / distance : 0
  const { easing, duration } = ease(name, velocity)
  return el.animate([{ translate: along(axis, from) }, { translate: along(axis, to) }], {
    easing,
    duration,
    delay: opts.delay ?? 0,
    fill: 'backwards',
  })
}

/** Under reduced motion the scene skips the shake and the fall (docs/DESIGN.md "움직임"). */
export const sceneReduced = (): boolean => reduced()

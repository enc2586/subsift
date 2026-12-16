import { cubicOut } from 'svelte/easing'
import { fade, scale } from 'svelte/transition'
import type { TransitionConfig } from 'svelte/transition'
import { reducedMotion } from '../../ui/onboarding/motion.svelte'

/** A row or tile leaving a list: shrinks a little as it fades; reduced motion only fades. */
export function leave(node: Element): TransitionConfig {
  return reducedMotion.current
    ? fade(node, { duration: 120 })
    : scale(node, { start: 0.96, duration: 160, easing: cubicOut })
}

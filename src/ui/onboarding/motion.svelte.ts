/**
 * Shared pieces for the onboarding's looping illustrations: the reduced-motion preference as
 * reactive state, and an attachment that pauses an element's CSS animations while it is off
 * screen or the tab is hidden (no work nobody can see).
 */

const query =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

class ReducedMotion {
  current = $state(query?.matches ?? false)
  constructor() {
    query?.addEventListener('change', () => (this.current = query.matches))
  }
}

/** `reducedMotion.current` is true when the user asked for less motion. */
export const reducedMotion = new ReducedMotion()

/**
 * Attachment: sets `data-paused` on the element while it is not visible (scrolled away, behind
 * another page of the guide, or the tab hidden). Styles pause animations with
 * `[data-paused] * { animation-play-state: paused }`.
 */
export function pauseWhenHidden(el: HTMLElement): () => void {
  let onScreen = true
  const sync = () => {
    const paused = !onScreen || document.visibilityState === 'hidden'
    el.toggleAttribute('data-paused', paused)
  }
  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            onScreen = entries[entries.length - 1]?.isIntersecting ?? true
            sync()
          },
          { threshold: 0.15 },
        )
      : null
  io?.observe(el)
  document.addEventListener('visibilitychange', sync)
  sync()
  return () => {
    io?.disconnect()
    document.removeEventListener('visibilitychange', sync)
  }
}

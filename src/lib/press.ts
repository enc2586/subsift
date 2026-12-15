/**
 * The press half of the 4px lip (CSS is in app.css `[data-press]`). One delegated listener
 * toggles `.is-down` while a pointer or Enter/Space holds an element with `data-press`. A tap is
 * shorter than the eye can follow, so the down state lasts at least PRESS_MIN ms.
 */

/** Shortest time the lip stays down, so a quick tap still shows. */
export const PRESS_MIN = 90

const downAt = new WeakMap<Element, number>()

function down(el: Element) {
  el.classList.add('is-down')
  downAt.set(el, performance.now())
}

function up(el: Element) {
  const left = PRESS_MIN - (performance.now() - (downAt.get(el) ?? 0))
  if (left > 0) setTimeout(() => el.classList.remove('is-down'), left)
  else el.classList.remove('is-down')
}

const pressable = (target: EventTarget | null): HTMLElement | null => {
  const el = (target as Element | null)?.closest?.('[data-press]') ?? null
  if (!el) return null
  if (el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled) return null
  return el as HTMLElement
}

/** A press that starts somewhere else (the deck's keyboard shortcuts press its buttons). */
export function pressFlash(el: Element | null | undefined) {
  if (!el) return
  down(el)
  up(el)
}

/** Call once at start-up. Returns a function that removes the listeners. */
export function installPress(): () => void {
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = pressable(e.target)
    if (!el) return
    down(el)
    const release = () => {
      up(el)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      el.removeEventListener('pointerleave', release)
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    el.addEventListener('pointerleave', release)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return
    const el = pressable(e.target)
    if (el && el === e.target) down(el)
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const el = pressable(e.target)
    if (el) up(el)
  }
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('keyup', onKeyUp)
  return () => {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeyDown)
    document.removeEventListener('keyup', onKeyUp)
  }
}

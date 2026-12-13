/**
 * Optional fullscreen for swiping cards, from a button in the deck: the browser's address bar and
 * tab strip give their room to the card.
 */
let active = $state(false)

if (typeof document !== 'undefined')
  document.addEventListener('fullscreenchange', () => (active = !!document.fullscreenElement))

export const fullscreen = {
  get active() {
    return active
  },
  /** False where the page can't ask for it (e.g. iPhone Safari). */
  get supported() {
    return typeof document !== 'undefined' && !!document.fullscreenEnabled
  },
}

/** Call from a tap. A refusal is fine: the deck works the same, just smaller. */
export function enterFullscreen() {
  if (!fullscreen.supported || document.fullscreenElement) return
  void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
}

export function exitFullscreen() {
  if (typeof document !== 'undefined' && document.fullscreenElement)
    void document.exitFullscreen().catch(() => {})
}

/** Whether the deck should point at its button: a touch screen that can go fullscreen and isn't. */
export function suggestFullscreen(): boolean {
  if (!fullscreen.supported || document.fullscreenElement) return false
  return matchMedia('(pointer: coarse)').matches
}

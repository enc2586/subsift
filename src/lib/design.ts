/**
 * Which design the app is drawn in, chosen in 설정: 'arcade' (A안 "말랑 아케이드", src/app.css)
 * or 'classic' (the shadcn/HIG design and the default, src/classic/app.css). Both use the components in
 * src/ui, which branch on CLASSIC below where the classic look differs; a few classic-only pieces
 * stay in src/classic. Each design has its own stylesheet and main.ts loads only the chosen one;
 * switching reloads the page.
 *
 * Kept in localStorage like the theme, so it is known before anything is mounted.
 */
export const DESIGNS = ['arcade', 'classic'] as const
export type Design = (typeof DESIGNS)[number]

export const DESIGN_KEY = 'subsift-design'

export const DEFAULT_DESIGN: Design = 'classic'

export function isDesign(v: unknown): v is Design {
  return (DESIGNS as readonly unknown[]).includes(v)
}

export function getDesign(): Design {
  try {
    const v = localStorage.getItem(DESIGN_KEY)
    return isDesign(v) ? v : DEFAULT_DESIGN
  } catch {
    return DEFAULT_DESIGN
  }
}

/**
 * True when the page is drawn in the classic design. Read once at start-up: switching reloads, so
 * it never changes while the app runs. Components in src/ui are shared by both designs and use it
 * where the classic one differs (markup, copy, motion); their <style> blocks do the same through
 * `:global([data-design='classic'])`, which main.ts sets on <html> before mounting.
 */
export const CLASSIC: boolean = getDesign() === 'classic'

/** Saves the choice and reloads, so the other design's stylesheet is the only one. */
export function setDesign(design: Design): void {
  if (design === getDesign()) return
  try {
    if (design === DEFAULT_DESIGN) localStorage.removeItem(DESIGN_KEY)
    else localStorage.setItem(DESIGN_KEY, design)
  } catch {
    // Storage blocked: nothing to switch to after the reload.
    return
  }
  location.reload()
}

/** "데이터 모두 삭제": nothing of ours stays on the device. Takes effect on the next load. */
export function clearDesign(): void {
  try {
    localStorage.removeItem(DESIGN_KEY)
  } catch {
    // Nothing stored.
  }
}

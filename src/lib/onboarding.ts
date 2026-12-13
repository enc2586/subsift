/**
 * First-run progress: which guide step the user is on, and when they asked Google for the export.
 * Kept in localStorage (small, synchronous, read before the first screen renders) so a user who
 * leaves to wait for Google's email comes back to "메일이 왔나요?" instead of the welcome screen.
 *
 * The helpers are pure; storage access goes through a `Storage`-like argument so tests run in Node.
 */

import { project } from './spring'
import { KO } from './i18n/core'
import type { I18n } from './i18n/core'

export const ONBOARDING_KEY = 'subsift-onboarding'

/** Takeout export page with only YouTube and YouTube Music selected. */
export const TAKEOUT_URL = 'https://takeout.google.com/settings/takeout/custom/youtube'

/** Guide steps, in order. The last one is "wait for the email". */
export const GUIDE_STEPS = ['open', 'choose', 'format', 'create', 'email'] as const
export type GuideStep = (typeof GUIDE_STEPS)[number]

/**
 * The steps shown for a browser whose preferred languages are `languages`. The HTML history (the
 * Takeout default) has localized dates we only read in Korean and English, so the "switch history
 * to JSON" step is shown only to everyone else. No language reported counts as Korean, like
 * `detectLocale`.
 */
export function guideSteps(languages: readonly string[] | undefined): readonly GuideStep[] {
  const first = languages?.find((l) => typeof l === 'string' && l.length > 0)
  const readsHtml = !first || /^(ko|en)\b/i.test(first)
  return readsHtml ? GUIDE_STEPS.filter((s) => s !== 'format') : GUIDE_STEPS
}

/** `guideSteps` for the running browser. */
export function deviceGuideSteps(): readonly GuideStep[] {
  return guideSteps(typeof navigator === 'undefined' ? undefined : navigator.languages)
}
export const LAST_STEP = GUIDE_STEPS.length - 1
/** Reaching this step means the user has (most likely) pressed "내보내기 생성". */
export const WAIT_STEP = GUIDE_STEPS.indexOf('email')

/** After this long a remembered export is stale: Google's download links expire after a week. */
export const WAIT_TTL_MS = 14 * 24 * 60 * 60 * 1000

export interface OnboardingProgress {
  /** Guide step index the user last saw. */
  step: number
  /** When the user reached the "wait for the email" step (ms), or null. */
  exportRequestedAt: number | null
}

export const EMPTY_PROGRESS: OnboardingProgress = { step: 0, exportRequestedAt: null }

export function clampStep(step: number, last = LAST_STEP): number {
  if (!Number.isFinite(step)) return 0
  return Math.min(last, Math.max(0, Math.round(step)))
}

/** Reads stored progress, tolerating anything (missing, corrupt, from an older shape). */
export function parseProgress(raw: string | null | undefined): OnboardingProgress {
  if (!raw) return { ...EMPTY_PROGRESS }
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return { ...EMPTY_PROGRESS }
  }
  if (typeof v !== 'object' || v === null) return { ...EMPTY_PROGRESS }
  const o = v as Record<string, unknown>
  const step = typeof o.step === 'number' ? clampStep(o.step) : 0
  const at = o.exportRequestedAt
  const exportRequestedAt = typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : null
  return { step, exportRequestedAt }
}

export function serializeProgress(p: OnboardingProgress): string {
  return JSON.stringify({ step: clampStep(p.step), exportRequestedAt: p.exportRequestedAt })
}

/**
 * Progress after the user lands on index `step` of `steps`. Reaching the wait step remembers when
 * (once).
 */
export function visitStep(
  p: OnboardingProgress,
  step: number,
  now: number,
  steps: readonly GuideStep[] = GUIDE_STEPS,
): OnboardingProgress {
  const s = clampStep(step, steps.length - 1)
  const wait = steps.indexOf('email')
  const exportRequestedAt = s >= wait ? (p.exportRequestedAt ?? now) : p.exportRequestedAt
  return { step: s, exportRequestedAt }
}

/** True while an export the user asked for may still be on its way (or waiting in the inbox). */
export function isWaiting(p: OnboardingProgress, now: number): boolean {
  if (p.exportRequestedAt === null) return false
  const age = now - p.exportRequestedAt
  return age >= 0 && age < WAIT_TTL_MS
}

/** Coarse "how long ago": 방금, 12분 전, 3시간 전, 2일 전 (just now, 12 min ago, …). */
export function since(from: number, now: number, l: I18n = KO): string {
  const min = Math.floor((now - from) / 60_000)
  if (min < 1) return l.t('since.now')
  if (min < 60) return l.t('since.minutes', { n: min })
  const h = Math.floor(min / 60)
  if (h < 24) return l.t('since.hours', { n: h })
  return l.t('time.daysAgo', { n: Math.floor(h / 24) })
}

/** Minimal Storage surface, so tests can pass a Map-backed fake. */
export type ProgressStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(): ProgressStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null // storage blocked (privacy mode, sandboxed iframe)
  }
}

export function loadProgress(s: ProgressStore | null = store()): OnboardingProgress {
  try {
    return parseProgress(s?.getItem(ONBOARDING_KEY))
  } catch {
    return { ...EMPTY_PROGRESS }
  }
}

export function saveProgress(p: OnboardingProgress, s: ProgressStore | null = store()): void {
  try {
    s?.setItem(ONBOARDING_KEY, serializeProgress(p))
  } catch {
    // Quota or blocked storage: progress is a convenience, not data.
  }
}

export function clearProgress(s: ProgressStore | null = store()): void {
  try {
    s?.removeItem(ONBOARDING_KEY)
  } catch {
    // ignore
  }
}

// ---- pager gesture -----------------------------------------------------------------------------

/** Deceleration for projecting a released page: between the deck's "fast" rate and scrolling. */
export const PAGE_DECELERATION = 0.995

/**
 * The page a horizontal drag settles on. `dx` is the finger's offset from the current page (px,
 * negative = dragged left, toward the next page), `vx` the release velocity (px/s). The resting
 * point is projected from the velocity and rounded to the nearest page, at most one page away,
 * so a flick turns one page and a slow drag past halfway does too.
 */
export function settlePage(
  index: number,
  dx: number,
  vx: number,
  width: number,
  count: number,
  rate = PAGE_DECELERATION,
): number {
  if (width <= 0 || count <= 0) return Math.max(0, Math.min(count - 1, index))
  const projected = dx + project(vx, rate)
  const delta = Math.max(-1, Math.min(1, Math.round(-projected / width)))
  return Math.max(0, Math.min(count - 1, index + delta))
}

// ---- home screen tip ---------------------------------------------------------------------------

/**
 * How to add the app to the home screen on this device, or '' when there is nothing to say
 * (already installed, or a desktop browser).
 */
export function homeScreenTip(
  ua: string,
  maxTouchPoints: number,
  standalone: boolean,
  l: I18n = KO,
): string {
  if (standalone) return ''
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
  if (ios) return l.t('onboarding.tipIos')
  if (/Android/.test(ua)) return l.t('onboarding.tipAndroid')
  return ''
}

/** `homeScreenTip` for the running browser. */
export function deviceHomeScreenTip(l: I18n = KO): string {
  if (typeof navigator === 'undefined' || typeof matchMedia !== 'function') return ''
  const standalone =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return homeScreenTip(navigator.userAgent, navigator.maxTouchPoints ?? 0, standalone, l)
}

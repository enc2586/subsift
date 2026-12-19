/**
 * Agreement to the terms and the privacy policy (YouTube Developer Policies III.A.1, III.A.2,
 * III.E.3.c). The welcome screen says that starting means agreeing to /terms and /privacy, and the
 * first press stores the version agreed to and when. No feature screen opens before that.
 *
 * Rule: when terms.html, privacy.html or the app's privacy.* summary changes what it says, raise
 * CONSENT_VERSION (and the `data-consent-version` in both documents, which
 * tests/legal-docs.test.ts keeps equal), so everyone is asked again.
 *
 * The helpers are pure; storage access goes through a `Storage`-like argument so tests run in Node.
 */

export const CONSENT_KEY = 'subsift-consent'

/** Version of /terms and /privacy. Raise it whenever either document changes. */
export const CONSENT_VERSION = 1

/** The static documents, relative to the app (works from a sub-folder too). */
export const TERMS_URL = './terms'
export const PRIVACY_URL = './privacy'

export interface Consent {
  /** CONSENT_VERSION agreed to. */
  version: number
  /** When (ms since epoch). */
  at: number
}

/** True when the user has not agreed to `current` (nothing stored, or an older version). */
export function needsConsent(stored: Consent | null, current: number = CONSENT_VERSION): boolean {
  return stored === null || stored.version < current
}

/** Screens that open before agreeing: the welcome (where agreeing happens) and the privacy notes. */
export const BEFORE_CONSENT: readonly string[] = ['welcome', 'privacy']

/** Where a request for `screen` lands: itself once agreed, else the welcome unless it is allowed. */
export function gateScreen<S extends string>(screen: S, agreed: boolean): S | 'welcome' {
  return agreed || BEFORE_CONSENT.includes(screen) ? screen : 'welcome'
}

export function parseConsent(raw: string | null | undefined): Consent | null {
  if (!raw) return null
  try {
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return null
    const { version, at } = v as Record<string, unknown>
    if (!Number.isInteger(version) || (version as number) < 1) return null
    if (typeof at !== 'number' || !Number.isFinite(at)) return null
    return { version: version as number, at }
  } catch {
    return null
  }
}

type ConsentStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(): ConsentStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null // storage blocked (privacy mode, sandboxed iframe)
  }
}

export function loadConsent(s: ConsentStore | null = store()): Consent | null {
  try {
    return parseConsent(s?.getItem(CONSENT_KEY))
  } catch {
    return null
  }
}

/** Records agreement to `version` now. Returns what was recorded, even if storage failed. */
export function saveConsent(
  now: number,
  version: number = CONSENT_VERSION,
  s: ConsentStore | null = store(),
): Consent {
  const c: Consent = { version, at: now }
  try {
    s?.setItem(CONSENT_KEY, JSON.stringify(c))
  } catch {
    // Quota or blocked storage: the app asks again next time.
  }
  return c
}

/** "데이터 모두 삭제": the next start asks again. */
export function clearConsent(s: ConsentStore | null = store()): void {
  try {
    s?.removeItem(CONSENT_KEY)
  } catch {
    // Nothing stored.
  }
}

/**
 * Short privacy claims must not promise more than the privacy screen (`privacy.*`) says: the
 * Takeout file is opened on the device, but channel and video IDs do go to the server, and bulk
 * unsubscribe goes through it. Absolute phrases from the static-app days must not come back.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SITE_DESCRIPTION } from '../build/site'
import en from '../src/lib/i18n/en'
import ko from '../src/lib/i18n/ko'
import type { MessageKey } from '../src/lib/i18n/core'

const ROOT = join(import.meta.dirname, '..')

const FORBIDDEN = [
  '서버로 전송되지 않',
  '서버로 보내지 않아요.',
  '모든 처리',
  '모든 데이터',
  '기기 안에서만',
  'never sent to a server',
  'never sent to the server',
  'never leaves',
  'all processing',
  'all data',
]

/** The short privacy lines shown outside the privacy screen. */
const KEYS: MessageKey[] = [
  'settings.privacyNote',
  'welcome.privacy',
  'upload.privacy',
  'privacy.localTitle',
]

const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8')) as {
  description: string
}

function expectNoAbsoluteClaim(label: string, text: string) {
  const lower = text.toLowerCase()
  for (const phrase of FORBIDDEN) expect(lower, `${label}: "${phrase}"`).not.toContain(phrase)
}

describe('privacy copy', () => {
  it('has no absolute claim in the meta and manifest descriptions', () => {
    expectNoAbsoluteClaim('meta description', SITE_DESCRIPTION)
    expectNoAbsoluteClaim('manifest description', manifest.description)
  })

  it('gives the manifest the same description as the page', () => {
    expect(manifest.description).toBe(SITE_DESCRIPTION)
  })

  it('has no absolute claim in the short privacy lines', () => {
    for (const [locale, catalog] of [
      ['ko', ko],
      ['en', en],
    ] as const) {
      for (const key of KEYS) {
        const m = catalog[key]
        const texts = typeof m === 'string' ? [m] : Object.values(m)
        expect(texts.length, `${locale} ${key}`).toBeGreaterThan(0)
        for (const text of texts) expectNoAbsoluteClaim(`${locale} ${key}`, text)
      }
    }
  })
})

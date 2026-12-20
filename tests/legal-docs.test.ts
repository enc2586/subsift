import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CONTACT_MARK,
  CONTACT_PLACEHOLDER,
  contactHtml,
  fillLegal,
  LEGAL_PAGES,
  publicBuildErrors,
  validContact,
} from '../build/legal.ts'

/**
 * The static documents /terms and /privacy (YouTube Developer Policies III.A.1, III.A.2, Google
 * API Services User Data Policy, PIPA art. 30) and the home page's description for OAuth review.
 */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const terms = read(LEGAL_PAGES.terms)
const privacy = read(LEGAL_PAGES.privacy)
const index = read('index.html')

/** The text of every <h2>, tags stripped. */
const headings = (html: string) =>
  [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim())

describe('privacy.html', () => {
  // PIPC 작성지침 목차 (Linear DEV-19, DEV-25): each needs its own section, in Korean and English.
  const KO = [
    '처리 목적',
    '처리하는 개인정보 항목',
    '만 14세 미만',
    '보유 기간',
    '파기',
    '제3자 제공',
    '처리 위탁',
    '국외 이전',
    '안전성 확보 조치',
    '자동 수집 장치',
    '권리와 행사 방법',
    '자동화된 결정',
    '보호책임자와 문의처',
    '구제 방법',
    'YouTube API 서비스',
    'Google API 사용자 데이터 정책',
    '처리방침의 변경',
  ]
  const EN = [
    'Purposes',
    'Information processed',
    'Children',
    'Retention',
    'Deletion',
    'third parties',
    'Processors',
    'International transfers',
    'Security',
    'Cookies and browser storage',
    'Your rights',
    'Automated decisions',
    'Privacy officer and contact',
    'Remedies',
    'YouTube API Services',
    'User Data Policy',
    'Changes',
  ]

  it('has every required section in both languages', () => {
    const h = headings(privacy)
    for (const title of [...KO, ...EN]) {
      expect(
        h.some((x) => x.includes(title)),
        title,
      ).toBe(true)
    }
  })

  it('names the host, the processors and the image requests', () => {
    expect(privacy).toContain('Oracle Cloud Infrastructure')
    expect(privacy).toContain('Discord Inc.')
    expect(privacy).toContain('i.ytimg.com')
  })

  it('has no placeholders left in the text', () => {
    for (const doc of [privacy, terms]) {
      expect(doc.split('-->').slice(1).join('')).not.toContain('class="todo"')
    }
  })

  it('links what Google and YouTube require', () => {
    for (const href of [
      'https://policies.google.com/privacy',
      'https://security.google.com/settings/security/permissions',
      'https://developers.google.com/terms/api-services-user-data-policy',
    ]) {
      expect(privacy).toContain(`href="${href}"`)
    }
    expect(privacy).toContain('Limited Use')
  })

  it('has the operator contact in both languages', () => {
    expect(privacy.split(CONTACT_MARK)).toHaveLength(3)
  })
})

describe('terms.html', () => {
  it('has the YouTube Terms sentence and link (III.A.1)', () => {
    expect(terms).toContain('href="https://www.youtube.com/t/terms"')
    expect(terms).toMatch(
      /Subsift를 쓰면\s+<a[^>]*>YouTube 서비스 약관<\/a\s*>에 동의하는 것으로 봐요/,
    )
    expect(terms).toMatch(
      /By using Subsift, you agree to be bound by the\s+<a[^>]*>\s*YouTube Terms/,
    )
  })
})

describe('both documents', () => {
  for (const [name, html] of [
    ['terms', terms],
    ['privacy', privacy],
  ] as const) {
    it(`${name}: open without JavaScript and with same-origin resources only`, () => {
      expect(html).not.toMatch(/<script/i)
      expect(html).toContain('<meta charset="UTF-8" />')
      // Only links leave the origin; no stylesheet, image or font from elsewhere.
      for (const m of html.matchAll(/<(link|img|source|iframe)\b[^>]*>/g)) {
        expect(m[0]).not.toMatch(/(href|src)="(https?:)?\/\//)
      }
    })
  }
})

describe('index.html', () => {
  it('says what the app does with Google data without JavaScript, and links the documents', () => {
    const noscript = index.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? ''
    expect(noscript).toContain('Google Takeout')
    expect(noscript).toContain('YouTube 구독을 한 번에 취소')
    expect(noscript).toContain('href="./privacy"')
    expect(noscript).toContain('href="./terms"')
  })
})

describe('contact', () => {
  it('accepts mailto: and https: only', () => {
    expect(validContact(' mailto:hello@example.com ')).toBe('mailto:hello@example.com')
    expect(validContact('https://example.com/contact')).toBe('https://example.com/contact')
    for (const bad of ['', 'hello@example.com', 'http://example.com', 'javascript:alert(1)']) {
      expect(validContact(bad)).toBe('')
    }
    expect(validContact(undefined)).toBe('')
  })

  it('fails a public build without a contact', () => {
    const origin = 'https://subsift.example.com'
    expect(publicBuildErrors({ publicOrigin: origin })).toHaveLength(1)
    expect(publicBuildErrors({ publicOrigin: origin, contact: '  ' })).toHaveLength(1)
    expect(publicBuildErrors({ publicOrigin: origin, contact: 'hello@example.com' })).toHaveLength(
      1,
    )
    expect(
      publicBuildErrors({ publicOrigin: origin, contact: 'mailto:hello@example.com' }),
    ).toEqual([])
    // Local and personal builds have no public origin and may leave it out.
    expect(publicBuildErrors({})).toEqual([])
    expect(publicBuildErrors({ publicOrigin: '', contact: '' })).toEqual([])
  })

  it('fills the documents with a link, or a visible placeholder', () => {
    expect(contactHtml('mailto:hello@example.com')).toBe(
      '<a href="mailto:hello@example.com">hello@example.com</a>',
    )
    expect(contactHtml('https://example.com/?a=1&b="2"')).toBe(CONTACT_PLACEHOLDER)
    expect(contactHtml('https://example.com/?a=1&b=2')).toBe(
      '<a href="https://example.com/?a=1&amp;b=2">https://example.com/?a=1&amp;b=2</a>',
    )
    const filled = fillLegal(privacy, 'mailto:hello@example.com')
    expect(filled).not.toContain(CONTACT_MARK)
    expect(filled.split('href="mailto:hello@example.com"')).toHaveLength(3)
    expect(fillLegal(privacy, '')).toContain(CONTACT_PLACEHOLDER)
  })
})

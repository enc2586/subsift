import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CSP_DIRECTIVES, CSP_HEADER, CSP_META } from '../build/csp.ts'

describe('CSP', () => {
  it('matches SPEC "개인정보 제약 2"', () => {
    expect(CSP_DIRECTIVES['connect-src']).toEqual([
      "'self'",
      'https://www.googleapis.com',
      'https://oauth2.googleapis.com',
    ])
    expect(CSP_DIRECTIVES['script-src']).toEqual(["'self'", 'https://accounts.google.com'])
    expect(CSP_DIRECTIVES['img-src']).toEqual([
      "'self'",
      'data:',
      'https://yt3.ggpht.com',
      'https://*.googleusercontent.com',
      'https://i.ytimg.com',
    ])
    expect(CSP_DIRECTIVES['default-src']).toEqual(["'self'"])
  })

  it('keeps header-only directives out of the meta tag', () => {
    expect(CSP_META).not.toContain('frame-ancestors')
    expect(CSP_HEADER).toContain("frame-ancestors 'none'")
    expect(CSP_META).not.toContain('"')
  })

  it('docs/DEPLOY.md shows the current header value', () => {
    const doc = readFileSync(new URL('../docs/DEPLOY.md', import.meta.url), 'utf8')
    expect(doc).toContain(`"${CSP_HEADER}"`)
  })
})

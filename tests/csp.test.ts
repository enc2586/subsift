import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CSP_DIRECTIVES, CSP_HEADER, CSP_META } from '../build/csp.ts'

describe('CSP', () => {
  it('matches SPEC "개인정보 제약 2"', () => {
    // Lookups and bulk unsubscribe go through our server; sign-in is a page navigation.
    expect(CSP_DIRECTIVES['connect-src']).toEqual(["'self'"])
    expect(CSP_DIRECTIVES['script-src']).toEqual(["'self'"])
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

describe('ad frame origin', () => {
  it('adds only frame-src for a valid https origin', async () => {
    const { cspHeader, cspMeta } = await import('../build/csp.ts')
    expect(cspMeta({ adFrameOrigin: 'https://ads.example.com' })).toContain(
      'frame-src https://ads.example.com',
    )
    expect(cspHeader({ adFrameOrigin: 'https://ads.example.com' })).toContain(
      "frame-ancestors 'none'",
    )
    expect(cspMeta({ adFrameOrigin: 'http://ads.example.com' })).not.toContain('frame-src')
    expect(cspMeta({ adFrameOrigin: "https://x.com 'unsafe-inline'" })).not.toContain('frame-src')
    expect(cspMeta()).toBe(cspMeta({ adFrameOrigin: '' }))
  })
})

describe('Cloudflare Pages _headers', () => {
  /** Header lines per URL pattern, in file order. */
  function parse(text: string): { pattern: string; lines: string[] }[] {
    const rules: { pattern: string; lines: string[] }[] = []
    for (const line of text.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue
      if (/^\s/.test(line)) rules.at(-1)!.lines.push(line.trim())
      else rules.push({ pattern: line, lines: [] })
    }
    return rules
  }

  it('sends the same headers as the cloud/ server, HSTS included', async () => {
    const { pagesHeaders, securityHeaders } = await import('../build/security-headers.ts')
    const all = parse(pagesHeaders()).find((r) => r.pattern === '/*')!.lines
    expect(all).toContain(`Content-Security-Policy: ${CSP_HEADER}`)
    expect(all.join('\n')).toContain("frame-ancestors 'none'")
    expect(all).toContain('Strict-Transport-Security: max-age=31536000')
    expect(all).toContain('! Access-Control-Allow-Origin')
    for (const [k, v] of Object.entries(securityHeaders({ hsts: true })))
      expect(all).toContain(`${k}: ${v}`)
  })

  it('uses the ad frame origin like the meta tag does', async () => {
    const { pagesHeaders } = await import('../build/security-headers.ts')
    const { cspHeader } = await import('../build/csp.ts')
    const o = { adFrameOrigin: 'https://ads.example.com' }
    expect(pagesHeaders(o)).toContain(`Content-Security-Policy: ${cspHeader(o)}\n`)
  })

  it('caches only hashed assets for good and hides pages.dev from search', async () => {
    const { pagesHeaders } = await import('../build/security-headers.ts')
    const rules = parse(pagesHeaders())
    expect(rules.find((r) => r.pattern === '/assets/*')?.lines).toEqual([
      'Cache-Control: public, max-age=31536000, immutable',
    ])
    expect(rules.filter((r) => r.pattern.includes('pages.dev')).map((r) => r.lines)).toEqual([
      ['X-Robots-Tag: noindex'],
      ['X-Robots-Tag: noindex'],
    ])
  })

  it('stays within Pages limits', async () => {
    const { PAGES_HEADERS_LIMITS, pagesHeaders } = await import('../build/security-headers.ts')
    const text = pagesHeaders({ adFrameOrigin: 'https://ads.example.com' })
    expect(parse(text).length).toBeLessThanOrEqual(PAGES_HEADERS_LIMITS.rules)
    expect(PAGES_HEADERS_LIMITS).toEqual({ rules: 100, lineLength: 2000 })
    for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(2000)
  })

  it('the build writes it as dist/_headers', async () => {
    const { hosting } = await import('../build/hosting.ts')
    const { pagesHeaders } = await import('../build/security-headers.ts')
    const files: { fileName?: string; source?: unknown }[] = []
    const plugin = hosting()
    const hook = plugin.generateBundle as (this: unknown) => void
    hook.call({ emitFile: (f: (typeof files)[number]) => files.push(f) })
    expect(files).toEqual([
      expect.objectContaining({ fileName: '_headers', source: pagesHeaders() }),
    ])
  })
})

describe('build public origin', () => {
  it('only a valid https origin counts', async () => {
    const { publicOrigin } = await import('../build/hosting.ts')
    expect(publicOrigin('https://app.example.com/')).toBe('https://app.example.com')
    expect(publicOrigin(' https://app.example.com:8443 ')).toBe('https://app.example.com:8443')
    expect(publicOrigin('http://app.example.com')).toBe('')
    expect(publicOrigin('https://app.example.com/x')).toBe('')
    expect(publicOrigin(undefined)).toBe('')
  })
})

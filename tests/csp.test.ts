import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CSP_DIRECTIVES, CSP_HEADER, cspMeta } from '../build/csp.ts'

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
    expect(cspMeta()).not.toContain('frame-ancestors')
    expect(CSP_HEADER).toContain("frame-ancestors 'none'")
    expect(cspMeta()).not.toContain('"')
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

describe('API origin', () => {
  it('adds only that origin to connect-src, in the meta tag and the header', async () => {
    const { cspDirectives, cspHeader, cspMeta } = await import('../build/csp.ts')
    const api = 'https://api.app.example.com'
    expect(cspDirectives({ apiOrigin: api })['connect-src']).toEqual(["'self'", api])
    expect(cspMeta({ apiOrigin: api })).toContain(`connect-src 'self' ${api};`)
    expect(cspHeader({ apiOrigin: api })).toContain(`connect-src 'self' ${api};`)
    expect({ ...cspDirectives({ apiOrigin: api }), 'connect-src': [] }).toEqual({
      ...cspDirectives(),
      'connect-src': [],
    })
    expect(cspMeta()).toBe(cspMeta({ apiOrigin: '' }))
  })

  it('drops anything but one https origin (or loopback http)', async () => {
    const { cspDirectives } = await import('../build/csp.ts')
    for (const bad of ['http://api.example.com', 'https://a.com https://b.com', "'unsafe-eval'"])
      expect(cspDirectives({ apiOrigin: bad })['connect-src']).toEqual(["'self'"])
    expect(cspDirectives({ apiOrigin: 'http://localhost:8787' })['connect-src']).toContain(
      'http://localhost:8787',
    )
  })

  it('the build takes an https origin and fails on anything else', async () => {
    const { apiOrigin, buildApiOrigin } = await import('../build/hosting.ts')
    expect(apiOrigin(undefined)).toBe('')
    expect(apiOrigin('  ')).toBe('')
    expect(apiOrigin('https://api.app.example.com/')).toBe('https://api.app.example.com')
    for (const bad of [
      'http://api.app.example.com',
      'https://api.app.example.com/api',
      'api.app.example.com',
      'http://localhost:8787',
    ])
      expect(() => apiOrigin(bad)).toThrow(/SUBSIFT_API_ORIGIN/)
    // A local check of the two-origin setup only, and only plain loopback.
    expect(apiOrigin('http://localhost:8787', { allowLoopback: true })).toBe(
      'http://localhost:8787',
    )
    expect(() => apiOrigin('http://192.168.0.2:8787', { allowLoopback: true })).toThrow()
    expect(buildApiOrigin({ SUBSIFT_API_ORIGIN: 'https://api.app.example.com' })).toBe(
      'https://api.app.example.com',
    )
    expect(() => buildApiOrigin({ SUBSIFT_API_ORIGIN: 'http://localhost:8787' })).toThrow()
    expect(
      buildApiOrigin({
        SUBSIFT_API_ORIGIN: 'http://localhost:8787',
        SUBSIFT_API_ORIGIN_LOOPBACK: '1',
      }),
    ).toBe('http://localhost:8787')
  })

  it('_headers carries the same policy as the meta tag', async () => {
    const { pagesHeaders } = await import('../build/security-headers.ts')
    const { cspHeader } = await import('../build/csp.ts')
    const o = { apiOrigin: 'https://api.app.example.com' }
    expect(pagesHeaders(o)).toContain(`Content-Security-Policy: ${cspHeader(o)}\n`)
  })
})

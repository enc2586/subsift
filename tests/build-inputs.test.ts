/**
 * The production build ships the app and the legal documents only. dev.html (the developer's stats
 * table) stays a dev-server page: building it would publish it and its script (assets/dev-*.js).
 */
import { join } from 'node:path'
import { resolveConfig } from 'vite'
import { describe, expect, it } from 'vitest'
import { LEGAL_PAGES } from '../build/legal'

const ROOT = join(import.meta.dirname, '..')

describe('build inputs', () => {
  it('are the app page and the legal documents, without the dev page', async () => {
    const config = await resolveConfig(
      { root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'silent' },
      'build',
      'production',
    )
    const input = config.build.rollupOptions.input
    expect(input).toEqual({ main: 'index.html', ...LEGAL_PAGES })
    expect(JSON.stringify(input)).not.toMatch(/dev/i)
  })
})

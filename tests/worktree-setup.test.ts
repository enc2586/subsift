import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lockMatches } from '../scripts/worktree-setup.ts'

const ROOT = join(import.meta.dirname, '..')

const json = (value: unknown) => JSON.stringify(value)

describe('lockMatches', () => {
  it('accepts matching required and installed optional packages', () => {
    const wanted = json({
      lockfileVersion: 3,
      packages: {
        '': { name: 'app' },
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-foo' },
        'node_modules/bar': { version: '2.0.0' },
        'node_modules/opt-mac': { version: '1.0.0', integrity: 'sha512-mac', optional: true },
        'node_modules/opt-linux': { version: '1.0.0', integrity: 'sha512-lin', optional: true },
        'node_modules/linked': { resolved: 'packages/local', link: true },
      },
    })
    const installed = json({
      lockfileVersion: 3,
      packages: {
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-foo' },
        'node_modules/bar': { version: '2.0.0' },
        'node_modules/opt-mac': { version: '1.0.0', integrity: 'sha512-mac', optional: true },
      },
    })

    expect(lockMatches(wanted, installed)).toBe(true)
  })

  it('rejects a required package with a version mismatch', () => {
    const wanted = json({
      packages: {
        '': {},
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-foo' },
      },
    })
    const installed = json({
      packages: {
        'node_modules/foo': { version: '1.2.4', integrity: 'sha512-foo' },
      },
    })

    expect(lockMatches(wanted, installed)).toBe(false)
  })

  it('rejects a required package with an integrity mismatch or missing integrity', () => {
    const wanted = json({
      packages: {
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-expected' },
      },
    })
    const wrongHash = json({
      packages: {
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-actual' },
      },
    })
    const missingHash = json({
      packages: {
        'node_modules/foo': { version: '1.2.3' },
      },
    })

    expect(lockMatches(wanted, wrongHash)).toBe(false)
    expect(lockMatches(wanted, missingHash)).toBe(false)
  })

  it('rejects a missing required package', () => {
    const wanted = json({
      packages: {
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-foo' },
        'node_modules/bar': { version: '2.0.0', integrity: 'sha512-bar' },
      },
    })
    const installed = json({
      packages: {
        'node_modules/foo': { version: '1.2.3', integrity: 'sha512-foo' },
      },
    })

    expect(lockMatches(wanted, installed)).toBe(false)
  })

  it('allows missing optional packages but rejects mismatched installed optional packages', () => {
    const wanted = json({
      packages: {
        'node_modules/foo': { version: '1.0.0', integrity: 'sha512-foo' },
        'node_modules/opt-a': { version: '1.0.0', integrity: 'sha512-optA', optional: true },
        'node_modules/opt-b': { version: '2.0.0', integrity: 'sha512-optB', optional: true },
      },
    })
    const missingOptional = json({
      packages: {
        'node_modules/foo': { version: '1.0.0', integrity: 'sha512-foo' },
      },
    })
    const staleOptionalVersion = json({
      packages: {
        'node_modules/foo': { version: '1.0.0', integrity: 'sha512-foo' },
        'node_modules/opt-a': { version: '0.9.0', integrity: 'sha512-optA', optional: true },
      },
    })
    const staleOptionalIntegrity = json({
      packages: {
        'node_modules/foo': { version: '1.0.0', integrity: 'sha512-foo' },
        'node_modules/opt-b': { version: '2.0.0', integrity: 'sha512-old', optional: true },
      },
    })

    expect(lockMatches(wanted, missingOptional)).toBe(true)
    expect(lockMatches(wanted, staleOptionalVersion)).toBe(false)
    expect(lockMatches(wanted, staleOptionalIntegrity)).toBe(false)
  })

  it('returns false for malformed JSON or missing packages object', () => {
    const valid = json({ packages: {} })

    expect(lockMatches('{not json', valid)).toBe(false)
    expect(lockMatches(valid, '{not json')).toBe(false)
    expect(lockMatches(json({}), valid)).toBe(false)
    expect(lockMatches(valid, json({ packages: null }))).toBe(false)
    expect(lockMatches(json({ packages: [] }), valid)).toBe(false)
    expect(lockMatches('null', valid)).toBe(false)
  })

  it('matches this checkout’s live package-lock.json and node_modules/.package-lock.json', () => {
    const wanted = readFileSync(join(ROOT, 'package-lock.json'), 'utf8')
    const installed = readFileSync(join(ROOT, 'node_modules', '.package-lock.json'), 'utf8')

    expect(lockMatches(wanted, installed)).toBe(true)
  })
})

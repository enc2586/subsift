import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- plain Node ESM script without a declaration file
import * as sensitive from '../scripts/check-sensitive.mjs'

const checkFileName: (filePath: string) => string[] = sensitive.checkFileName
const checkContent: (filePath: string, text: string) => string[] = sensitive.checkContent

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'check-sensitive.mjs')

describe('checkFileName', () => {
  it('blocks archives and Takeout directories', () => {
    expect(checkFileName('takeout.zip')).toHaveLength(1)
    expect(checkFileName('exports/backup.tgz')).toHaveLength(1)
    expect(checkFileName('exports/backup.tar.gz')).toHaveLength(1)
    expect(checkFileName('TAKEOUT.TAR.GZ')).toHaveLength(1)
    expect(checkFileName('Takeout/YouTube/file.txt')).toHaveLength(1)
    expect(checkFileName('takeout-20261211/file.txt')).toHaveLength(1)
    expect(checkFileName('downloads/takeout-2026/info.txt')).toHaveLength(1)
  })

  it('blocks decision exports at root and in subdirectories', () => {
    expect(checkFileName('subsift-decisions.json')).toHaveLength(1)
    expect(checkFileName('exports/subsift-decisions.json')).toHaveLength(1)
    expect(checkFileName('a/b/subsift-unsub.csv')).toHaveLength(1)
    expect(checkFileName('notes/subsift-summary.txt')).toHaveLength(1)
  })

  it('blocks private/ files except private/README.md', () => {
    expect(checkFileName('private/README.md')).toEqual([])
    expect(checkFileName('private/notes.txt')).toHaveLength(1)
    expect(checkFileName('private/sub/data.json')).toHaveLength(1)
  })

  it('allows tests/fixtures/* paths', () => {
    expect(checkFileName('tests/fixtures/takeout-ko.zip')).toEqual([])
    expect(checkFileName('tests/fixtures/Takeout/watch-history.json')).toEqual([])
  })

  it('blocks .env files while allowing .env.example templates', () => {
    expect(checkFileName('.env')).toHaveLength(1)
    expect(checkFileName('cloud/.env')).toHaveLength(1)
    expect(checkFileName('.env.local')).toHaveLength(1)
    expect(checkFileName('.env.example')).toEqual([])
    expect(checkFileName('cloud/.env.example')).toEqual([])
    expect(checkFileName('cloud/env.example')).toEqual([])
  })

  it('allows ordinary source files', () => {
    expect(checkFileName('src/lib/takeout.ts')).toEqual([])
    expect(checkFileName('tests/takeout.test.ts')).toEqual([])
    expect(checkFileName('package.json')).toEqual([])
  })
})

describe('checkContent', () => {
  it('flags Google API keys, OAuth client IDs, client secrets, and access tokens', () => {
    const apiKey = 'AI' + 'za' + 'a'.repeat(35)
    const clientId = '123456' + '-' + 'a'.repeat(20) + '.apps.google' + 'usercontent.com'
    const clientSecret = 'GOC' + 'SPX-' + 'a'.repeat(20)
    const accessToken = 'ya' + '29.' + 'a'.repeat(20)

    expect(checkContent('a.txt', `key=${apiKey}`)).toEqual(['a.txt: looks like a Google API key'])
    expect(checkContent('b.txt', `id=${clientId}`)).toEqual(['b.txt: looks like a OAuth client ID'])
    expect(checkContent('c.txt', `secret=${clientSecret}`)).toEqual([
      'c.txt: looks like a OAuth client secret',
    ])
    expect(checkContent('d.txt', `token=${accessToken}`)).toEqual([
      'd.txt: looks like a OAuth access token',
    ])
  })

  it('allows clean content and obvious fake test placeholders', () => {
    expect(
      checkContent('example.ts', 'key=test-key client=test-client.apps.googleusercontent.com'),
    ).toEqual([])
  })
})

describe('check-sensitive CLI staged mode', () => {
  it('inspects staged index bytes even when the working tree was cleaned, and works from subdirs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subsift-guard-'))
    try {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
      git('init', '-q')
      mkdirSync(join(dir, 'sub'), { recursive: true })

      const target = join(dir, 'sub', 'leak.txt')
      const fakeKey = 'AI' + 'za' + 'b'.repeat(35)
      writeFileSync(target, `API_KEY=${fakeKey}\n`)
      git('add', 'sub/leak.txt')
      // Overwrite working tree with clean text while the secret remains staged in the index.
      writeFileSync(target, 'API_KEY=clean\n')

      let failed = false
      let stderr = ''
      try {
        execFileSync(process.execPath, [SCRIPT], {
          cwd: join(dir, 'sub'),
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (err) {
        failed = true
        stderr = (err as { stderr?: string }).stderr ?? ''
      }

      expect(failed).toBe(true)
      expect(stderr).toContain('sub/leak.txt: looks like a Google API key')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

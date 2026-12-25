#!/usr/bin/env node
// Blocks commits that look like they contain real personal data or credentials.
// Usage: node scripts/check-sensitive.mjs          (staged files — used by the pre-commit hook)
//        node scripts/check-sensitive.mjs --all    (every tracked file — used in CI)
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MAX_BYTES = 5_000_000
const FIXTURES = /^tests\/fixtures\//
const NAME_RULES = [
  [/(^|\/)private\/(?!README\.md$)/, 'private/ folder is for your own data'],
  [/(^|\/)takeout[^/]*\//i, 'Google Takeout folder'],
  [/\.zip$/i, 'zip archive (Takeout?)'],
  [/\.(tgz|tar\.gz)$/i, 'compressed archive (Takeout?)'],
  [/(watch|search)-history\.(json|html)$/i, 'YouTube history file'],
  [/(시청|검색) 기록/, 'YouTube history file (Korean)'],
  [/subscriptions\.csv$|구독.*\.csv$/i, 'subscriptions file'],
  [/(^|\/)\.env(\.|$)(?!example)/, '.env file'],
  [/client_secret.*\.json$|credentials.*\.json$/i, 'OAuth client secret'],
  [/(^|\/)subsift-.*\.(json|csv|txt)$/, 'decision export from the app'],
]
const CONTENT_RULES = [
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/\b\d{6,}-[0-9a-z]{20,}\.apps\.googleusercontent\.com\b/, 'OAuth client ID'],
  [/GOCSPX-[0-9A-Za-z_-]{20,}/, 'OAuth client secret'],
  [/ya29\.[0-9A-Za-z_-]{20,}/, 'OAuth access token'],
]

export function checkFileName(filePath) {
  if (FIXTURES.test(filePath)) return []
  const hits = []
  for (const [re, why] of NAME_RULES) {
    if (re.test(filePath)) hits.push(`${filePath}: ${why}`)
  }
  return hits
}

export function checkContent(filePath, text) {
  const hits = []
  for (const [re, why] of CONTENT_RULES) {
    if (re.test(text)) hits.push(`${filePath}: looks like a ${why}`)
  }
  return hits
}

function readTarget(root, filePath, all) {
  if (all) {
    const fullPath = join(root, filePath)
    if (!existsSync(fullPath)) return null
    if (statSync(fullPath).size > MAX_BYTES) return null
    const buf = readFileSync(fullPath)
    if (buf.length > MAX_BYTES || buf.includes(0)) return null // skip big/binary
    return buf.toString('utf8')
  }
  // Read staged bytes from the git index rather than the working tree so partial staging
  // (`git add -p`) or unstaged edits cannot hide staged secrets.
  const size = Number(
    execFileSync('git', ['cat-file', '-s', `:${filePath}`], {
      cwd: root,
      encoding: 'utf8',
    }).trim(),
  )
  if (!Number.isFinite(size) || size > MAX_BYTES) return null
  const buf = execFileSync('git', ['show', `:${filePath}`], {
    cwd: root,
    maxBuffer: 6 * 1024 * 1024,
  })
  if (buf.length > MAX_BYTES || buf.includes(0)) return null // skip big/binary
  return buf.toString('utf8')
}

function main() {
  const all = process.argv.includes('--all')
  const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })
  const files = (
    all ? git('ls-files', '-z') : git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
  )
    .split('\0')
    .filter(Boolean)

  const problems = []
  for (const f of files) {
    problems.push(...checkFileName(f))
    let text
    try {
      text = readTarget(ROOT, f, all)
    } catch {
      continue
    }
    if (text === null) continue
    problems.push(...checkContent(f, text))
  }

  if (problems.length) {
    console.error('\n✋ Subsift guard: possible personal data or secrets\n')
    for (const p of problems) console.error('  - ' + p)
    console.error('\nRemove them from the commit (git restore --staged <file>).')
    console.error('Real Takeout files belong in ./private/ (git-ignored).\n')
    process.exit(1)
  }
  if (all) console.log(`Subsift guard: ${files.length} tracked files OK`)
}

// import.meta.main is Node 24.2+; before that, compare the script path.
const isMain =
  import.meta.main ??
  (!!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
if (isMain) main()

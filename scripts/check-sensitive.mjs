#!/usr/bin/env node
// Blocks commits that look like they contain real personal data or credentials.
// Usage: node scripts/check-sensitive.mjs          (staged files — used by the pre-commit hook)
//        node scripts/check-sensitive.mjs --all    (every tracked file — used in CI)
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'

const all = process.argv.includes('--all')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const files = (
  all ? git('ls-files', '-z') : git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
)
  .split('\0')
  .filter(Boolean)

const FIXTURES = /^tests\/fixtures\//
const NAME_RULES = [
  [/(^|\/)private\/(?!README\.md$)/, 'private/ folder is for your own data'],
  [/(^|\/)Takeout\//i, 'Google Takeout folder'],
  [/\.zip$/i, 'zip archive (Takeout?)'],
  [/(watch|search)-history\.(json|html)$/i, 'YouTube history file'],
  [/(시청|검색) 기록/, 'YouTube history file (Korean)'],
  [/subscriptions\.csv$|구독.*\.csv$/i, 'subscriptions file'],
  [/(^|\/)\.env(\.|$)(?!example)/, '.env file'],
  [/client_secret.*\.json$|credentials.*\.json$/i, 'OAuth client secret'],
  [/^subsift-.*\.(json|csv|txt)$/, 'decision export from the app'],
]
const CONTENT_RULES = [
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/\b\d{6,}-[0-9a-z]{20,}\.apps\.googleusercontent\.com\b/, 'OAuth client ID'],
  [/GOCSPX-[0-9A-Za-z_-]{20,}/, 'OAuth client secret'],
  [/ya29\.[0-9A-Za-z_-]{20,}/, 'OAuth access token'],
]

const problems = []
for (const f of files) {
  if (!FIXTURES.test(f)) {
    for (const [re, why] of NAME_RULES) if (re.test(f)) problems.push(`${f}: ${why}`)
  }
  if (!existsSync(f)) continue
  let text
  try {
    const buf = readFileSync(f)
    if (buf.length > 5_000_000 || buf.includes(0)) continue // skip big/binary
    text = buf.toString('utf8')
  } catch {
    continue
  }
  for (const [re, why] of CONTENT_RULES)
    if (re.test(text)) problems.push(`${f}: looks like a ${why}`)
}

if (problems.length) {
  console.error('\n✋ Subsift guard: possible personal data or secrets\n')
  for (const p of problems) console.error('  - ' + p)
  console.error('\nRemove them from the commit (git restore --staged <file>).')
  console.error('Real Takeout files belong in ./private/ (git-ignored).\n')
  process.exit(1)
}
if (all) console.log(`Subsift guard: ${files.length} tracked files OK`)

/**
 * Claude Code PreToolUse hook (.claude/settings.json): blocks Edit/Write/NotebookEdit on files in
 * the main checkout, so agents work in their own worktree (AGENTS.md, "파일을 고치기 전에").
 *
 * Reads the hook payload on stdin. Exit 2 blocks the call and shows stderr to the agent; exit 0
 * lets it through. Files outside any git checkout, or in a linked worktree, always pass.
 * `.git/allow-agent-root-edits` in the main checkout turns the guard off (only when the user asks).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

let filePath = ''
try {
  const input = JSON.parse(readFileSync(0, 'utf8')) as {
    cwd?: string
    tool_input?: { file_path?: string; notebook_path?: string }
  }
  const raw = input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? ''
  filePath = raw && !isAbsolute(raw) ? resolve(input.cwd ?? process.cwd(), raw) : raw
} catch {
  process.exit(0)
}
if (!filePath) process.exit(0)

// The file may not exist yet: ask git from the nearest existing folder.
let dir = dirname(filePath)
while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir)

const git = (...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()

let top: string
let main: string
try {
  top = resolve(git('rev-parse', '--show-toplevel'))
  main = dirname(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir')))
} catch {
  process.exit(0) // not in a git checkout
}

if (top !== main) process.exit(0) // a linked worktree
if (existsSync(join(main, '.git', 'allow-agent-root-edits'))) process.exit(0)

console.error(
  [
    `Blocked: ${filePath} is in the main checkout (${main}).`,
    'Agents edit only in their own worktree. Create one and continue there:',
    '  git fetch origin',
    '  git worktree add ~/.t3/worktrees/subsift/<name> -b t3/<name> origin/main',
    '  cd ~/.t3/worktrees/subsift/<name> && npm run worktree:setup',
    'Do not work around this with shell writes. Only if the user explicitly asked for edits in the',
    'main checkout in this thread: touch .git/allow-agent-root-edits (remove it when done).',
  ].join('\n'),
)
process.exit(2)

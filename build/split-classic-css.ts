/**
 * Moves the classic design's style overrides out of the shared stylesheet, after a production
 * build, into the stylesheet of the classic entry (src/classic/index.ts).
 *
 * The components in src/ui serve both designs. Their <style> blocks hold the arcade rules plus a
 * classic section under `:global([data-design='classic'])` (lib/design.ts). Those rules can only
 * ever match in the classic design, so arcade visitors need not download them: this plugin cuts
 * every rule whose selectors all start with that prefix out of the shared CSS chunks and appends
 * them, in the same order, to the classic entry's CSS, which loads after the shared CSS (so ties
 * resolve as before). The changed files get new content hashes and every reference is updated.
 */
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import type { Plugin } from 'vite'

/** The prefix as the minifier writes it (quotes dropped). */
export const CLASSIC_PREFIX = '[data-design=classic]'

/** At-rules whose body is rules, so the split goes inside them. */
const GROUPING = /^@(media|supports|container|layer|starting-style|scope|document)\b/

/**
 * Splits CSS text into top-level pieces: `selector{…}` rules, `@x{…}` blocks and `@x …;`
 * statements, skipping over strings and comments.
 */
export function topLevel(css: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '"' || c === "'") {
      const end = css.indexOf(c, i + 1)
      i = end < 0 ? css.length : end
    } else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end < 0 ? css.length : end + 1
    } else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) {
        out.push(css.slice(start, i + 1))
        start = i + 1
      }
    } else if (c === ';' && depth === 0) {
      out.push(css.slice(start, i + 1))
      start = i + 1
    }
  }
  const rest = css.slice(start)
  if (rest.trim()) out.push(rest)
  return out
}

/** Selectors of a rule's prelude, split on top-level commas. */
function selectors(prelude: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of prelude) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/** Cuts the classic-only rules out of `css`: `kept` stays, `moved` goes to the classic entry. */
export function splitClassic(css: string): { kept: string; moved: string } {
  let kept = ''
  let moved = ''
  for (const piece of topLevel(css)) {
    const open = piece.indexOf('{')
    if (open < 0 || !piece.endsWith('}')) {
      kept += piece
      continue
    }
    const prelude = piece.slice(0, open)
    const head = prelude.trim()
    if (head.startsWith('@')) {
      if (!GROUPING.test(head)) {
        kept += piece
        continue
      }
      const inner = splitClassic(piece.slice(open + 1, -1))
      if (inner.kept.trim()) kept += `${prelude}{${inner.kept}}`
      if (inner.moved.trim()) moved += `${prelude}{${inner.moved}}`
      continue
    }
    if (selectors(prelude).every((s) => s.startsWith(CLASSIC_PREFIX))) moved += piece
    else kept += piece
  }
  return { kept, moved }
}

/** `assets/App-AbC123.css` with a new hash for `source`, in the same shape. */
function rehash(fileName: string, source: string): string {
  const hash = createHash('sha256').update(source).digest('base64url').slice(0, 8)
  return fileName.replace(/-[\w-]{8}\.css$/, `-${hash}.css`)
}

export function splitClassicCss(): Plugin {
  return {
    name: 'subsift:split-classic-css',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const entry = Object.values(bundle).find(
          (c) => c.type === 'chunk' && c.facadeModuleId?.endsWith('/src/classic/index.ts'),
        )
        if (!entry || entry.type !== 'chunk') return
        const own = [...(entry.viteMetadata?.importedCss ?? [])]
        if (own.length !== 1) throw new Error(`classic entry has ${own.length} stylesheets`)
        const targetName = own[0]!

        const renames = new Map<string, string>()
        const sources = new Map<string, string>()
        let moved = ''
        const cssFiles = Object.keys(bundle)
          .filter((f) => f.endsWith('.css') && f !== targetName)
          .sort()
        for (const fileName of cssFiles) {
          const asset = bundle[fileName]
          if (asset?.type !== 'asset') continue
          const split = splitClassic(String(asset.source))
          if (!split.moved) continue
          moved += split.moved
          sources.set(fileName, split.kept)
        }
        if (!moved) return
        const target = bundle[targetName]
        if (target?.type !== 'asset') throw new Error(`${targetName} is not in the bundle`)
        sources.set(targetName, String(target.source) + moved)

        for (const [fileName, source] of sources) {
          const next = rehash(fileName, source)
          renames.set(basename(fileName), basename(next))
          delete bundle[fileName]
          this.emitFile({ type: 'asset', fileName: next, source })
        }
        const rename = (text: string) => {
          for (const [from, to] of renames) text = text.replaceAll(from, to)
          return text
        }
        for (const item of Object.values(bundle)) {
          if (item.type === 'chunk') {
            item.code = rename(item.code)
            const css = item.viteMetadata?.importedCss
            if (css)
              for (const f of [...css]) {
                const to = renames.get(basename(f))
                if (to) {
                  css.delete(f)
                  css.add(f.replace(basename(f), to))
                }
              }
          } else if (item.fileName.endsWith('.html') || item.fileName.endsWith('.js')) {
            item.source = rename(String(item.source))
          }
        }
      },
    },
  }
}

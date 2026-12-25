import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Keeps the design scales honest (docs/DESIGN.md "스케일"): type size, line height, letter
 * spacing, radius and spacing in <style> blocks and Tailwind classes must come from the tokens in
 * src/app.css. A new one-off value fails here instead of drifting in unnoticed.
 */

const SRC = new URL('../src/', import.meta.url).pathname

function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.svelte') || f === 'app.css' || f === 'classic/app.css')
    .map((f) => `${dir}${f}`)
}

/** The CSS of a file: the <style> blocks of a component, or all of app.css. */
function cssOf(file: string): string {
  const text = readFileSync(file, 'utf8')
  if (file.endsWith('.css')) return text
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
}

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Hit {
  file: string
  prop: string
  value: string
}

function declarations(prop: RegExp): Hit[] {
  const out: Hit[] = []
  for (const file of sources(SRC)) {
    const css = strip(cssOf(file))
    for (const m of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;}\n]+)/g)) {
      if (!prop.test(m[1])) continue
      out.push({
        file: file.slice(SRC.length),
        prop: m[1],
        value: m[2].replace(/!important/, '').trim(),
      })
    }
  }
  return out
}

/** Splits a value on spaces outside parentheses: `0 calc(1px + env(x)) 2px`. */
function topLevel(value: string): string[] {
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of value) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) {
      if (cur) parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) parts.push(cur)
  return parts
}

const fmt = (hits: Hit[]) => hits.map((h) => `${h.file}: ${h.prop}: ${h.value}`)

/** Values that are not a number to snap: keywords, fluid sizes and computed lengths. */
const COMPUTED =
  /^(inherit|revert|initial|unset|auto|normal|0|50%|100%)$|^(clamp|calc|min|max|env)\(/

describe('design tokens in <style> blocks', () => {
  it('font-size uses --text-*', () => {
    const bad = declarations(/^font-size$/).filter(
      (h) => !/^var\(--(text-[0-9a-z]+|avatar-font)[,)]/.test(h.value) && !COMPUTED.test(h.value),
    )
    expect(fmt(bad)).toEqual([])
  })

  it('line-height uses --leading-* (a fixed length is allowed to match an icon or bar)', () => {
    const bad = declarations(/^line-height$/).filter(
      (h) =>
        !/^var\(--leading-(none|tight|snug|compact|normal|relaxed)\)$/.test(h.value) &&
        !/rem$/.test(h.value) &&
        // A classic override that hands the line back to the parent
        h.value !== 'inherit',
    )
    expect(fmt(bad)).toEqual([])
  })

  it('letter-spacing uses --tracking-*', () => {
    const bad = declarations(/^letter-spacing$/).filter(
      (h) => !/^var\(--tracking-(tight|snug|normal|wide|wider)\)$/.test(h.value),
    )
    expect(fmt(bad)).toEqual([])
  })

  it('border-radius uses --radius-*, 50% (circle) or 0', () => {
    const bad = declarations(/^border(-[a-z]+)*-radius$/).filter((h) =>
      topLevel(h.value).some(
        (v) => !/^(0|50%|inherit|var\(--radius-(2xs|xs|sm|md|lg|xl|2xl|3xl|full)\))$/.test(v),
      ),
    )
    expect(fmt(bad)).toEqual([])
  })

  const SPACE =
    /^(0|auto|revert)$|^-?\d+(\.\d+)?(%|vw|vh|dvh|svh|cqw)$|^var\(--space-(half|1|2|3|4|5|6|8|10|12|16)\)$/
  const COMPUTED_LEN = /^(calc|clamp|min|max|env)\(/
  const isSpacingValue = (value: string) =>
    topLevel(value).every((v) => SPACE.test(v) || COMPUTED_LEN.test(v))

  it('padding, margin and gap use --space-* (or 0, auto, %, viewport units, computed)', () => {
    const ALLOWED = new Set([
      // A one-off that has no step: the deck's top inset clears the fixed header and bar.
      'ui/Deck.svelte: padding-top: 5rem',
      // Card.svelte's --pad and --gap hold --space-* (Arcade) or fluid clamp() values (Classic).
      'ui/Card.svelte: gap: var(--gap)',
      'ui/Card.svelte: padding: var(--pad)',
      'ui/Card.svelte: padding: var(--space-2) var(--pad)',
    ])
    const bad = declarations(/^(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?$/)
      .filter((h) => !ALLOWED.has(`${h.file}: ${h.prop}: ${h.value}`))
      .filter((h) => !isSpacingValue(h.value))
    expect(fmt(bad)).toEqual([])
  })

  it('rejects off-scale or unknown var() tokens in spacing checks', () => {
    expect(isSpacingValue('var(--space-4)')).toBe(true)
    expect(isSpacingValue('0 calc(var(--space-3) * -1) auto')).toBe(true)
    expect(isSpacingValue('max(var(--space-2), env(safe-area-inset-top))')).toBe(true)
    expect(isSpacingValue('var(--space-7)')).toBe(false)
    expect(isSpacingValue('var(--space-99)')).toBe(false)
    expect(isSpacingValue('var(--custom-pad)')).toBe(false)
    expect(isSpacingValue('0 var(--space-7)')).toBe(false)
    expect(isSpacingValue('13px')).toBe(false)
  })
})

describe('design tokens in Tailwind classes', () => {
  // Classes also live in .ts files (tv() variants, class tables), which sources() leaves out.
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.svelte') || f.endsWith('.ts'))
    .map((f) => `${SRC}${f}`)

  it('has no arbitrary type, tracking, leading or radius values', () => {
    const bad: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '')
      for (const m of text.matchAll(
        /(?<![\w-])((?:[a-z-]+:)*(?:text|tracking|leading|rounded)-\[[^\]]+\])/g,
      )) {
        bad.push(`${file.slice(SRC.length)}: ${m[1]}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('has no spacing steps off the 4px grid (p-3.5, gap-7 …)', () => {
    const OFF =
      /(?<![\w-])((?:[a-z-]+:)*-?(?:p[xytblr]?|m[xytblr]?|gap(?:-[xy])?|space-[xy])-(?:\d+\.5|7|9|11|14))(?![\w.-])/g
    // mt-0.5 style nudges are the 2px step; 14 stays off the scale too.
    const bad: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '')
      for (const m of text.matchAll(OFF)) {
        if (/-0\.5$/.test(m[1])) continue
        bad.push(`${file.slice(SRC.length)}: ${m[1]}`)
      }
    }
    expect(bad).toEqual([])
  })
})

import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { selectors, splitClassic, topLevel } from '../build/split-classic-css.ts'

describe('splitClassic', () => {
  it('moves rules whose every selector is under the classic prefix', () => {
    const css =
      '.a.svelte-1{color:red}[data-design=classic] .a.svelte-1{color:blue}' +
      '[data-design=classic] .b,[data-design=classic] .c{margin:0}'
    expect(splitClassic(css)).toEqual({
      kept: '.a.svelte-1{color:red}',
      moved:
        '[data-design=classic] .a.svelte-1{color:blue}[data-design=classic] .b,[data-design=classic] .c{margin:0}',
    })
  })

  it('keeps a selector list that mixes both designs', () => {
    const css = '.a,[data-design=classic] .b{display:none}'
    expect(splitClassic(css)).toEqual({ kept: css, moved: '' })
  })

  it('splits inside @media and @supports, keeping the wrapper on both sides', () => {
    const css =
      '@media (width<=599px){.a{gap:0}[data-design=classic] .a{gap:1px}}' +
      '@supports (display:grid){[data-design=classic] .g{display:grid}}'
    expect(splitClassic(css)).toEqual({
      kept: '@media (width<=599px){.a{gap:0}}',
      moved:
        '@media (width<=599px){[data-design=classic] .a{gap:1px}}' +
        '@supports (display:grid){[data-design=classic] .g{display:grid}}',
    })
  })

  it('leaves unreferenced keyframes, font faces and statements alone', () => {
    const css =
      '@charset "UTF-8";@keyframes k{0%{opacity:0}}@font-face{font-family:x}' +
      '.q{content:"}[data-design=classic] .z{"}'
    expect(splitClassic(css)).toEqual({ kept: css, moved: '' })
  })

  it('moves classic-only @keyframes while keeping shared and unreferenced ones', () => {
    const css =
      '.a{animation:pop 1s,shared 1s}' +
      '[data-design=classic] .b{animation:pop-classic 1s,shared 2s}' +
      '@keyframes pop{from{opacity:0}}' +
      '@keyframes pop-classic{from{opacity:0}}' +
      '@keyframes shared{from{opacity:0}}' +
      '@keyframes orphan{from{opacity:0}}'
    expect(splitClassic(css)).toEqual({
      kept:
        '.a{animation:pop 1s,shared 1s}' +
        '@keyframes pop{from{opacity:0}}' +
        '@keyframes shared{from{opacity:0}}' +
        '@keyframes orphan{from{opacity:0}}',
      moved:
        '[data-design=classic] .b{animation:pop-classic 1s,shared 2s}' +
        '@keyframes pop-classic{from{opacity:0}}',
    })
  })

  it('moves classic-only @keyframes inside @media and drops empty wrappers from kept', () => {
    const css =
      '.a{color:red}' +
      '[data-design=classic] .done{animation:pop 1s}' +
      '@keyframes pop{from{opacity:0}}' +
      '@media (prefers-reduced-motion:reduce){' +
      '[data-design=classic] .done{animation-name:fade}' +
      '@keyframes fade{from{opacity:0}}}'
    expect(splitClassic(css)).toEqual({
      kept: '.a{color:red}',
      moved:
        '[data-design=classic] .done{animation:pop 1s}' +
        '@media (prefers-reduced-motion:reduce){[data-design=classic] .done{animation-name:fade}}' +
        '@keyframes pop{from{opacity:0}}' +
        '@media (prefers-reduced-motion:reduce){@keyframes fade{from{opacity:0}}}',
    })
  })

  it('keeps non-empty @media wrappers when moving a classic-only @keyframes out of them', () => {
    const css =
      '@media (prefers-reduced-motion:reduce){' +
      '.a{animation:none}' +
      '[data-design=classic] .done{animation-name:fade}' +
      '@keyframes fade{from{opacity:0}}}'
    expect(splitClassic(css)).toEqual({
      kept: '@media (prefers-reduced-motion:reduce){.a{animation:none}}',
      moved:
        '@media (prefers-reduced-motion:reduce){[data-design=classic] .done{animation-name:fade}}' +
        '@media (prefers-reduced-motion:reduce){@keyframes fade{from{opacity:0}}}',
    })
  })

  it('handles comments and quoted attribute values in preludes', () => {
    const css =
      '/* { classic, note */[data-design=classic] [data-x="a,b)c"]{color:blue}' +
      '[data-design=classic] [data-y="\\"a,b"],/* c */[data-design=classic] .c{margin:0}' +
      '.a{content:"\\"}"}[data-design=classic] .d{padding:0}'
    expect(splitClassic(css)).toEqual({
      kept: '.a{content:"\\"}"}',
      moved:
        '/* { classic, note */[data-design=classic] [data-x="a,b)c"]{color:blue}' +
        '[data-design=classic] [data-y="\\"a,b"],/* c */[data-design=classic] .c{margin:0}' +
        '[data-design=classic] .d{padding:0}',
    })
  })
})

describe('topLevel', () => {
  it('skips braces in strings (including escaped quotes) and comments', () => {
    expect(topLevel('/* { */.a{content:"{"}.b{x:y}')).toEqual(['/* { */.a{content:"{"}', '.b{x:y}'])
    expect(topLevel('.a{content:"\\"{";x:\'\\\'}\'}.b{content:"\\\\"}')).toEqual([
      '.a{content:"\\"{";x:\'\\\'}\'}',
      '.b{content:"\\\\"}',
    ])
  })
})

describe('classic CSS source audit', () => {
  const SRC = new URL('../src/', import.meta.url).pathname
  const GROUPING = /^@(media|supports|container|layer|starting-style|scope|document)\b/i
  const KEYFRAMES = /^@(?:-(?:webkit|moz|o)-)?keyframes\b/i
  const PREFIX = ":global([data-design='classic'])"

  function collectUnprefixed(css: string, file: string, bad: string[]): void {
    for (const piece of topLevel(css)) {
      const open = piece.indexOf('{')
      if (open < 0 || !piece.endsWith('}')) continue
      const prelude = piece.slice(0, open).trim()
      if (prelude.startsWith('@')) {
        if (KEYFRAMES.test(prelude)) continue
        if (GROUPING.test(prelude)) collectUnprefixed(piece.slice(open + 1, -1), file, bad)
        continue
      }
      for (const sel of selectors(prelude)) {
        if (!sel.startsWith(PREFIX)) bad.push(`${file}: ${sel}`)
      }
    }
  }

  it('prefixes every selector after a Classic design marker in shared components', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.svelte') && !f.startsWith('classic/'))
      .sort()
    const bad: string[] = []
    for (const file of files) {
      const text = readFileSync(`${SRC}${file}`, 'utf8')
      for (const styleMatch of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
        const style = styleMatch[1]
        const marker = [...style.matchAll(/\/\*[\s\S]*?\*\//g)].find((m) =>
          /Classic design/i.test(m[0]),
        )
        if (!marker || marker.index === undefined) continue
        const after = style.slice(marker.index + marker[0].length).replace(/\/\*[\s\S]*?\*\//g, '')
        collectUnprefixed(after, file, bad)
      }
    }
    expect(bad).toEqual([])
  })
})

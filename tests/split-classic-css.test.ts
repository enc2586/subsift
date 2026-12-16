import { describe, expect, it } from 'vitest'
import { splitClassic, topLevel } from '../build/split-classic-css.ts'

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

  it('leaves keyframes, font faces and statements alone', () => {
    const css =
      '@charset "UTF-8";@keyframes k{0%{opacity:0}}@font-face{font-family:x}' +
      '.q{content:"}[data-design=classic] .z{"}'
    expect(splitClassic(css)).toEqual({ kept: css, moved: '' })
  })
})

describe('topLevel', () => {
  it('skips braces in strings and comments', () => {
    expect(topLevel('/* { */.a{content:"{"}.b{x:y}')).toEqual(['/* { */.a{content:"{"}', '.b{x:y}'])
  })
})

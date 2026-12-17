import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The color names the Tailwind theme defines (`--color-*` in src/app.css) and the list
 * tailwind-merge is told about (`COLORS` in src/lib/utils.ts) are written by hand in two places.
 * If they drift, `cn()` silently stops merging `bg-<name>` against `bg-<other>`.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

const themeColors = (css: string) => [...css.matchAll(/--color-([\w-]+):/g)].map((m) => m[1])

const mergeColors = (() => {
  const list = read('../src/lib/utils.ts').match(/const COLORS = \[([\s\S]*?)\]/)?.[1] ?? ''
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1])
})()

describe('theme color names', () => {
  it('lists every color once in utils.ts', () => {
    expect(mergeColors.length).toBeGreaterThan(0)
    expect(new Set(mergeColors).size).toBe(mergeColors.length)
  })

  it('app.css --color-* names equal COLORS in utils.ts', () => {
    expect(themeColors(read('../src/app.css')).sort()).toEqual([...mergeColors].sort())
  })

  it('classic app.css only uses names that COLORS knows', () => {
    const unknown = themeColors(read('../src/classic/app.css')).filter(
      (name) => !mergeColors.includes(name),
    )
    expect(unknown).toEqual([])
  })
})

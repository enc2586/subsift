import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Data charts are drawn with LayerChart (docs/DESIGN.md "차트"). A hand-written <svg> outside the
 * icon set and the explanatory illustrations is almost always a new chart that skipped it.
 */

const SRC = new URL('../src/', import.meta.url).pathname

/** Not charts: the icon set, the mascot and illustrations that show no real data. */
const RAW_SVG_ALLOWED = new Set([
  'ui/Icon.svelte',
  'ui/Cherry.svelte',
  'ui/onboarding/GuideArt.svelte',
  'ui/plan/CriteriaArt.svelte',
  // The classic design (src/classic) keeps its own copies.
  'classic/Icon.svelte',
  'classic/onboarding/GuideArt.svelte',
  'classic/plan/CriteriaArt.svelte',
  'classic/unsub/UnsubArt.svelte',
])

const svelteFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
  f.endsWith('.svelte'),
)

describe('charts', () => {
  it('only the icon set and illustrations write <svg> by hand', () => {
    const bad = svelteFiles.filter(
      (f) => !RAW_SVG_ALLOWED.has(f) && /<svg[\s>]/.test(readFileSync(`${SRC}${f}`, 'utf8')),
    )
    expect(bad).toEqual([])
  })

  it('charts use the SVG-only LayerChart entry', () => {
    const bad = svelteFiles.filter((f) =>
      /from 'layerchart'/.test(readFileSync(`${SRC}${f}`, 'utf8')),
    )
    expect(bad).toEqual([])
  })
})

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CSP_META } from '../build/csp'

/**
 * YouTube Developer Policies III.F.2.a: a page that shows YouTube content (channel pictures,
 * handles, subscriber and upload numbers, video titles and thumbnails) must show YouTube's logo,
 * linking to YouTube. Every screen that draws such data uses `YouTubeAttribution`
 * (docs/DESIGN.md "YouTube 로고"). Like the LayerChart test, this reads the sources: a new
 * component that draws the data without it fails here.
 */

const SRC = new URL('../src/', import.meta.url).pathname
const PUBLIC = new URL('../public/', import.meta.url).pathname

const svelteFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
  f.endsWith('.svelte'),
)

/** The source without comments, so a word in a comment does not count as a use. */
function code(file: string): string {
  return readFileSync(`${SRC}${file}`, 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** Fields that only exist because YouTube's API returned them. */
const API_DATA = /(?<![\w-])(thumbnailUrl|recentUploads|subscriberCount|description)(?![\w-])/

const uses = (file: string) => /YouTubeAttribution/.test(code(file))

/**
 * Files that read those fields without showing them themselves. Each names the files that do
 * show them for this one, and those must use the logo.
 */
const HANDS_ON: Record<string, { why: string; shownBy: string[] }> = {
  'ui/Deck.svelte': {
    why: 'passes the lookup result to the card, the detail sheet and the side panel',
    shownBy: ['ui/Card.svelte', 'ui/CardDetail.svelte', 'ui/ChannelInsight.svelte'],
  },
  'ui/plan/AvatarRail.svelte': {
    why: 'one of several strips on the plan screen, which carries the single logo',
    shownBy: ['ui/plan/Plan.svelte'],
  },
  'ui/unsub/ChannelRow.svelte': {
    why: 'a row of the manual list and the review, both on the result screen',
    shownBy: ['ui/result/Piles.svelte', 'classic/result/Piles.svelte'],
  },
  'ui/unsub/ManualList.svelte': {
    why: 'the result screen lists the same channels under the piles, which carry its one logo',
    shownBy: ['ui/result/Piles.svelte', 'classic/result/Piles.svelte'],
  },
  'classic/unsub/Picks.svelte': {
    why: 'the classic review list, on the result screen under the piles',
    shownBy: ['ui/result/Piles.svelte', 'classic/result/Piles.svelte'],
  },
}

/** Screens named in the issue (DEV-17) that must credit YouTube, whatever the names above say. */
const SCREENS = [
  'ui/Card.svelte',
  'ui/CardDetail.svelte',
  'ui/ChannelInsight.svelte',
  'ui/plan/Plan.svelte',
  'ui/result/Piles.svelte',
  'classic/result/Piles.svelte',
  // The run dialog of the unsubscribe panel (the lists on the page are credited by the piles).
  'ui/UnsubscribePanel.svelte',
]

describe('YouTube attribution', () => {
  it('every component that draws YouTube API data uses YouTubeAttribution', () => {
    const bad = svelteFiles.filter(
      (f) =>
        f !== 'ui/YouTubeAttribution.svelte' &&
        API_DATA.test(code(f)) &&
        !uses(f) &&
        !(f in HANDS_ON),
    )
    expect(bad).toEqual([])
  })

  it('the screens that show it all use YouTubeAttribution', () => {
    expect(SCREENS.filter((f) => !uses(f))).toEqual([])
  })

  it('a file that hands the data on names components that do show it, and they use the logo', () => {
    for (const [file, { why, shownBy }] of Object.entries(HANDS_ON)) {
      expect(why, file).not.toBe('')
      expect(svelteFiles, file).toContain(file)
      for (const host of shownBy) expect(uses(host), `${file} → ${host}`).toBe(true)
    }
  })

  it('does not keep an exemption for a file that no longer reads the data', () => {
    const stale = Object.keys(HANDS_ON).filter((f) => !API_DATA.test(code(f)))
    expect(stale).toEqual([])
  })

  it('the logo is a same-origin file, allowed by the CSP, in YouTube’s two official variants', () => {
    for (const f of ['youtube-logo-light.png', 'youtube-logo-dark.png']) {
      expect(existsSync(`${PUBLIC}brand/${f}`), f).toBe(true)
      expect(statSync(`${PUBLIC}brand/${f}`).size, f).toBeGreaterThan(1000)
    }
    expect(CSP_META).toMatch(/img-src 'self'/)
  })

  it('the logo is never drawn below 20px tall, never recoloured and always links to YouTube', () => {
    const text = readFileSync(`${SRC}ui/YouTubeAttribution.svelte`, 'utf8')
    expect(text).toMatch(/height:\s*20px/)
    expect(text).toMatch(/https:\/\/www\.youtube\.com\//)
    expect(text).toMatch(/target="_blank"/)
    expect(text).toMatch(/rel="noopener noreferrer"/)
    expect(text).toMatch(/aria-label=\{t\('attribution\.label'\)\}/)
    // No filter, opacity or blend that would change the logo's colours.
    const style = text.slice(text.indexOf('<style>'))
    expect(style).not.toMatch(/filter|opacity|mix-blend|mask|color:/)
  })

  it('always says where the data comes from: a caption before the logo, never the logo alone', () => {
    // Exception rule (docs/DESIGN.md "YouTube 로고"): none. Every place that shows the logo has
    // room for the caption, so the component has no logo-only variant and the caption sits
    // outside any {#if}. The caption labels the logo; the logo is never a word in a sentence.
    const text = code('ui/YouTubeAttribution.svelte')
    const markup = text.slice(text.indexOf('</script>'), text.indexOf('<style>'))
    expect(markup).not.toMatch(/\{#if/)
    const caption = markup.indexOf("{t('attribution.from')}")
    expect(caption).toBeGreaterThan(-1)
    expect(caption).toBeLessThan(markup.indexOf('<img'))
    // The logo's clear space (the play triangle of a 20px logo) between the caption and the logo.
    expect(text).toMatch(/gap:\s*var\(--space-2\)/)
    const ko = readFileSync(`${SRC}lib/i18n/ko.ts`, 'utf8')
    expect(ko).toContain("'attribution.from': '제공',")
    expect(ko).toMatch(/'attribution\.label': 'YouTube 제공 · /)
    // Only the documented props: no prop may hide the caption.
    expect(text).toMatch(/let \{ channelId, class: cls = '' \}/)
  })

  it('draws the logo at 20px or taller wherever the component is given a class', () => {
    // A caller may add spacing only. A height or width override would resize the logo.
    const calls: string[] = []
    for (const f of svelteFiles) {
      for (const m of code(f).matchAll(/<YouTubeAttribution([^>]*)\/?>/g)) calls.push(m[1].trim())
    }
    expect(calls.length).toBeGreaterThan(0)
    for (const attrs of calls) expect(attrs, attrs).not.toMatch(/\b(h|w|size|scale)-/)
  })
})

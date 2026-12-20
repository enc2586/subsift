import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { cspMeta } from './build/csp.ts'
import { buildApiOrigin, hosting } from './build/hosting.ts'
import { legalPages } from './build/legal.ts'
import { serviceWorker } from './build/pwa.ts'
import { splitClassicCss } from './build/split-classic-css.ts'
import { version } from './build/version.ts'

/**
 * Puts the CSP <meta> right after <meta charset> (before any script) on every page, in the dev
 * server and in the build.
 */
function csp(): Plugin {
  const CHARSET = '<meta charset="UTF-8" />'
  // Hosted builds with ads set SUBSIFT_AD_FRAME_ORIGIN so the meta policy allows the ad frame, and
  // builds whose API is on its own host set SUBSIFT_API_ORIGIN (build/hosting.ts).
  const policy = cspMeta({
    adFrameOrigin: process.env.SUBSIFT_AD_FRAME_ORIGIN,
    apiOrigin: buildApiOrigin(),
  })
  const tag = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`
  return {
    name: 'subsift:csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!html.includes(CHARSET)) throw new Error(`${ctx.filename}: missing ${CHARSET}`)
        return html.replace(CHARSET, `${CHARSET}\n    ${tag}`)
      },
    },
  }
}

/**
 * Link-preview and search metadata on the app page. Crawlers need absolute URLs for the image,
 * so og:url/og:image are added only when the build knows its public origin.
 */
function seo(): Plugin {
  const TITLE = 'Subsift'
  const DESC =
    '내 유튜브 시청 기록으로 구독 채널마다 얼마나 봤는지 보고, 카드를 넘기면서 안 보는 구독을 정리해요. 시청 기록 파일은 기기에서만 열어요.'
  const origin = (process.env.SUBSIFT_PUBLIC_ORIGIN ?? '').replace(/\/+$/, '')
  const valid = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  const meta = [
    `<meta name="description" content="${esc(DESC)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${TITLE}" />`,
    `<meta property="og:title" content="${esc('Subsift — 낡은 유튜브 구독, 넘기면서 정리해요')}" />`,
    `<meta property="og:description" content="${esc(DESC)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...(valid
      ? [
          `<meta property="og:url" content="${origin}/" />`,
          `<meta property="og:image" content="${origin}/og.png" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<link rel="canonical" href="${origin}/" />`,
        ]
      : []),
  ].join('\n    ')
  return {
    name: 'subsift:seo',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.filename.endsWith('index.html')) return html
        return html.replace('</title>', `</title>\n    ${meta}`)
      },
    },
  }
}

export default defineConfig({
  // Relative URLs so the build works from any folder (e.g. https://host/subsift/).
  base: './',
  plugins: [
    tailwindcss(),
    svelte(),
    csp(),
    seo(),
    // /terms and /privacy (adds their pages to the inputs below); a public build needs a contact.
    legalPages(),
    version(),
    splitClassicCss(),
    hosting(),
    serviceWorker(),
  ],
  resolve: {
    // shadcn-svelte primitives (src/ui/primitives) import through these; see components.json.
    alias: {
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      $ui: fileURLToPath(new URL('./src/ui', import.meta.url)),
    },
  },
  // The primitives' deps sit behind lazily loaded screens, so the dev server would find them late
  // and reload the page mid-import. Pre-bundle them up front.
  optimizeDeps: {
    include: ['clsx', 'tailwind-merge', 'tailwind-variants'],
  },
  build: {
    // Fonts are never inlined as data: URLs: the CSP allows fonts from 'self' only, and some Jua
    // subsets are under Vite's 4 KB inline limit.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    // dev.html (the developer's stats table) is not an input: the dev server opens it from the
    // project root, and builds leave it and its script out.
    rollupOptions: {
      input: { main: 'index.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})

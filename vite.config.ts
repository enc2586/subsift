import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { cspMeta } from './build/csp.ts'
import { serviceWorker } from './build/pwa.ts'
import { version } from './build/version.ts'

/**
 * Puts the CSP <meta> right after <meta charset> (before any script) on every page, in the dev
 * server and in the build.
 */
function csp(): Plugin {
  const CHARSET = '<meta charset="UTF-8" />'
  // Hosted builds with ads set SUBSIFT_AD_FRAME_ORIGIN so the meta policy allows the ad frame.
  const policy = cspMeta({ adFrameOrigin: process.env.SUBSIFT_AD_FRAME_ORIGIN })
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

export default defineConfig({
  // Relative URLs so the build works from any folder (e.g. https://host/subsift/).
  base: './',
  plugins: [svelte(), csp(), version(), serviceWorker()],
  build: {
    rollupOptions: {
      input: { main: 'index.html', dev: 'dev.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})

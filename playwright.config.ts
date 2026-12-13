import { defineConfig } from '@playwright/test'
import { DEV_PORT, HOST, ORIGIN, PREVIEW_ORIGIN, PREVIEW_PORT } from './e2e/ports'

// Opt in to reuse a server you started yourself on this checkout's ports (E2E_REUSE=1). Off by
// default: a server already listening there may belong to another checkout, and the run would
// then test that code, or fail when its owner stops it.
const reuseExistingServer = !process.env.CI && !!process.env.E2E_REUSE

// scripts/e2e.ts sets E2E_SERVERS to the servers the selected specs use (only pwa.spec.ts needs the
// preview, whose build is most of a short run). Both when it is not set.
const servers = {
  dev: {
    command: `npx vite --host ${HOST} --port ${DEV_PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer,
    timeout: 60_000,
  },
  preview: {
    // Production build for e2e/pwa.spec.ts (CSP meta, service worker, offline). Its own folder:
    // dist/ is what the personal cloud/ server hands to the tablet, so a test run must not replace it.
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --host ${HOST} --port ${PREVIEW_PORT} --strictPort`,
    url: PREVIEW_ORIGIN,
    reuseExistingServer,
    timeout: 120_000,
  },
}

/**
 * Specs that check behavior (requests, storage, service worker, copy), not layout or touch. They
 * give the same result in every viewport, so the tablet projects skip them; desktop runs them, and
 * the phone project keeps the ones the public app needs there. A spec that measures boxes, drags,
 * or branches on hasTouch belongs in every project.
 */
const behaviorOnly = /(i18n|pwa|unsubscribe|update)\.spec\.ts/

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  // Several sessions share one machine; scripts/e2e.ts also limits how many runs go at once.
  workers: process.env.CI ? undefined : 3,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: ORIGIN,
    // The UI follows the browser language; the existing specs check Korean copy.
    locale: 'ko-KR',
    trace: 'retain-on-failure',
    // The flow downloads files and uses a confirm() dialog; keep browser defaults otherwise.
    acceptDownloads: true,
  },
  webServer: (process.env.E2E_SERVERS ?? 'dev,preview')
    .split(',')
    .flatMap((name) => servers[name as keyof typeof servers] ?? []),
  projects: [
    {
      name: 'tablet-portrait',
      testIgnore: behaviorOnly,
      use: { browserName: 'chromium', viewport: { width: 800, height: 1280 }, hasTouch: true },
    },
    {
      name: 'tablet-landscape',
      testIgnore: behaviorOnly,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 }, hasTouch: true },
    },
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      // A typical phone (the public app's main audience). Runs the first-run flow.
      name: 'phone',
      testMatch: /(onboarding|hosted|i18n|overflow)\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})

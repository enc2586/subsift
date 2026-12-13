import { defineConfig } from '@playwright/test'
import { DEV_PORT, HOST, ORIGIN, PREVIEW_ORIGIN, PREVIEW_PORT } from './e2e/ports'

// Opt in to reuse a server you started yourself on this checkout's ports (E2E_REUSE=1). Off by
// default: a server already listening there may belong to another checkout, and the run would
// then test that code, or fail when its owner stops it.
const reuseExistingServer = !process.env.CI && !!process.env.E2E_REUSE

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
  webServer: [
    {
      command: `npx vite --host ${HOST} --port ${DEV_PORT} --strictPort`,
      url: ORIGIN,
      reuseExistingServer,
      timeout: 60_000,
    },
    {
      // Production build for e2e/pwa.spec.ts (CSP meta, service worker, offline). Its own folder:
      // dist/ is what the personal cloud/ server hands to the tablet, so a test run must not replace it.
      command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --host ${HOST} --port ${PREVIEW_PORT} --strictPort`,
      url: PREVIEW_ORIGIN,
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'tablet-portrait',
      use: { browserName: 'chromium', viewport: { width: 800, height: 1280 }, hasTouch: true },
    },
    {
      name: 'tablet-landscape',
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

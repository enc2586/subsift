import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4173',
    // The UI follows the browser language; the existing specs check Korean copy.
    locale: 'ko-KR',
    trace: 'retain-on-failure',
    // The flow downloads files and uses a confirm() dialog; keep browser defaults otherwise.
    acceptDownloads: true,
  },
  webServer: [
    {
      command: 'npx vite --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // Production build for e2e/pwa.spec.ts (CSP meta, service worker, offline).
      command: 'npx vite build && npx vite preview --port 4174 --strictPort',
      url: 'http://localhost:4174',
      reuseExistingServer: !process.env.CI,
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

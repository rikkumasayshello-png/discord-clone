import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against a live stack (API on :4000, web on :3000) with the seeded database.
 *
 *   npm run db:seed        # ensure the demo accounts + server exist
 *   npm run dev            # API + web
 *   npm run e2e:install    # one-time: download Chromium
 *   npm run e2e
 *
 * Override the web URL with E2E_BASE_URL if you serve the production build elsewhere.
 */
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    permissions: ['microphone', 'camera'],
    launchOptions: {
      // Fake media devices so voice joins work headlessly without real hardware.
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});

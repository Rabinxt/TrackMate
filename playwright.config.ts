import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests against a self-contained app: the built client served by the API over an
 * in-memory database with recorded AI fixtures (server/scripts/e2eServer.ts), so no Atlas, Gemini
 * key or dev servers are needed.
 *
 *   npm run test:a11y   accessibility checks (axe), desktop
 *   npm run test:e2e    the §20 acceptance flow, on desktop and on a phone viewport
 */
const PORT = 4173;
/** E2E_BASE_URL: run against an already running app (e.g. production) instead of the e2e server. */
const EXTERNAL = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: EXTERNAL ?? `http://localhost:${PORT}`,
    channel: 'chromium-headless-shell',
    timezoneId: 'UTC',
    // Fail fast on a wrong selector instead of waiting out the whole test.
    actionTimeout: 15_000,
  },
  projects: [
    // Axe checks the settled page, not a frame mid-fade (motion is checked by the e2e projects).
    {
      name: 'a11y',
      testMatch: /a11y\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], reducedMotion: 'reduce' },
    },
    {
      name: 'desktop',
      testMatch: /acceptance\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
    // Pixel 7: a phone viewport with touch, still Chromium.
    { name: 'mobile', testMatch: /acceptance\.spec\.ts/, use: { ...devices['Pixel 7'] } },
  ],
  webServer: EXTERNAL
    ? undefined
    : {
        command: 'npm run build -w @trackmate/client && npm run e2e:server -w @trackmate/server',
        url: `http://localhost:${PORT}/api/health/ready`,
        timeout: 180_000,
        reuseExistingServer: false,
        env: { E2E_PORT: String(PORT), LOG_LEVEL: 'warn' },
      },
});

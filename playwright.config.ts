import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests (accessibility checks with axe). They run against a self-contained app: the built
 * client served by the API over an in-memory database with recorded AI fixtures
 * (server/scripts/e2eServer.ts), so no Atlas, Gemini key or dev servers are needed.
 *
 *   npm run test:a11y
 */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    channel: 'chromium-headless-shell',
    timezoneId: 'UTC',
  },
  webServer: {
    command: 'npm run build -w @trackmate/client && npm run e2e:server -w @trackmate/server',
    url: `http://localhost:${PORT}/api/health/ready`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT), LOG_LEVEL: 'warn' },
  },
});

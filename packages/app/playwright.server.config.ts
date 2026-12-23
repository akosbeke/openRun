import { defineConfig, devices } from '@playwright/test';

const PORT = 5181;

// The web view as the self-hosted server serves it: both built, with a fresh database
export default defineConfig({
  testDir: 'e2e-server',
  // The tests share one account
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    // The default, en-US, would start setup in miles
    locale: 'en-IE',
    timezoneId: 'Europe/Berlin',
    actionTimeout: 5000,
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command:
      'npm run build -w @plansays/server --prefix ../.. && npm run build:server && node scripts/e2eServer.ts',
    env: { PORT: String(PORT) },
    // Once the account is there
    wait: { stdout: /Ready for the tests/ },
    // The builds are part of the start
    timeout: 180_000,
    reuseExistingServer: false,
    // So the script can remove its database
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});

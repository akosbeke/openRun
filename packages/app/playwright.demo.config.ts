import { defineConfig, devices } from '@playwright/test';

const PORT = 5180;

// The browser demo as it is hosted: built, with its headers
export default defineConfig({
  testDir: 'e2e-demo',
  fullyParallel: true,
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    // The default, en-US, has miles
    locale: 'en-IE',
    timezoneId: 'Europe/Berlin',
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: `npm run build:demo && npx vite preview --mode demo --port ${PORT} --strictPort`,
    // As the host gives the commit it builds from
    env: { CF_PAGES_COMMIT_SHA: 'e2e-build' },
    url: `http://localhost:${PORT}`,
    // The build is part of the start
    timeout: 180_000,
    // One left running can serve an older build
    reuseExistingServer: false,
  },
});

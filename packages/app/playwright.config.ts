import { defineConfig, devices } from '@playwright/test';

const PORT = 5179;

export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    // The default, en-US, would start setup in miles
    locale: 'en-IE',
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // Connects intervals.icu without its sign-in
    env: { INTERVALS_KEY: '1' },
    reuseExistingServer: !process.env['CI'],
  },
});

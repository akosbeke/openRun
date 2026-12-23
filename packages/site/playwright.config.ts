import { defineConfig, devices } from '@playwright/test';

const PORT = 5184;

// The website as it is hosted: built, with its headers
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  use: { baseURL: `http://localhost:${PORT}`, ...devices['Desktop Chrome'] },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // The build is part of the start
    timeout: 60_000,
    // One left running can serve an older build
    reuseExistingServer: false,
  },
});

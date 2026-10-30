import { defineConfig } from '@playwright/test';

// A dedicated port: 4200 is often taken by other projects' dev servers.
const baseURL = 'http://localhost:4317';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  // A stuck browser must never hold the run open: stop everything after 10 minutes.
  globalTimeout: 10 * 60_000,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      // Galaxy S21 FE viewport (the mockups' 384×832). Uses the installed Chrome
      // so no Playwright browser download is needed.
      name: 'Galaxy S21 FE',
      use: {
        channel: 'chrome',
        viewport: { width: 384, height: 832 },
        deviceScaleFactor: 2.8,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: 'npm start -- --port 4317',
    url: baseURL,
    reuseExistingServer: false,
    // Generous: a busy Mac can take minutes to compile the dev server.
    timeout: 300_000,
  },
});

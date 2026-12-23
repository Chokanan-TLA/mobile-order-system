import { defineConfig } from '@playwright/test';

// Browser tests: the built site on its own in-memory database.
// npm run test:e2e (once per computer first: npx playwright install chromium)
export default defineConfig({
  testDir: 'e2e',
  workers: 1, // all tests share one server and its data
  use: { baseURL: 'http://localhost:4174', locale: 'th-TH', timezoneId: 'Asia/Bangkok' },
  webServer: { command: 'node e2e/server.js', url: 'http://localhost:4174/api/health' },
});

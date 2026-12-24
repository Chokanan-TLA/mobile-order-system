import { defineConfig } from '@playwright/test';

// Browser tests on the built site.
// npm run test:e2e (once per computer first: npx playwright install chromium)
export default defineConfig({
  testDir: 'e2e',
  use: {
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
    contextOptions: { reducedMotion: 'reduce' }, // no waiting for windows to glide in
  },
});

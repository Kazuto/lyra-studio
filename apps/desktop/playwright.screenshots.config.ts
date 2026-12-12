import { defineConfig } from '@playwright/test';

// The README's and the guide's pictures (e2e/screenshots/), apart from the suite: `pnpm screenshots`.
export default defineConfig({
  testDir: 'e2e/screenshots',
  timeout: 300_000,
  workers: 1,
  reporter: 'list',
});

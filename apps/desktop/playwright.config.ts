import { defineConfig } from '@playwright/test';

// Runs against the built app (`pnpm --filter @lyra/desktop build` first).
export default defineConfig({
  testDir: 'e2e',
  // The README's pictures; see playwright.screenshots.config.ts.
  testIgnore: 'screenshots/**',
  timeout: 60_000,
  workers: 1,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
});

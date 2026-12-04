import { defineConfig } from '@playwright/test';

// Runs against the built app (`pnpm --filter @lyra/desktop build` first).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
});

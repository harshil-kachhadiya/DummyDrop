import { defineConfig } from '@playwright/test';

// Network-dependent checks against real public forms (not part of CI): npm run test:real
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.manual.ts',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { headless: false },
});

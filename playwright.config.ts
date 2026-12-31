import { defineConfig, devices } from '@playwright/test'

/** The real production build, driven like a person would. */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173',
    // The tour has been seen, except in its own tests.
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'pundit-toured', value: 'yes' }] }] },
    actionTimeout: 8000, screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'app', testIgnore: ['phone.spec.ts'], use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', testMatch: 'phone.spec.ts', use: devices['Pixel 7'] },
  ],
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', port: 4173, reuseExistingServer: !process.env.CI },
})

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT) || 3187;
const desktop = { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: 'e2e',
  outputDir: '.verify/results',
  reporter: [['list'], ['html', { outputFolder: '.verify/report', open: 'never' }]],
  timeout: 120_000,
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: 'node server.js',
    url: `http://localhost:${PORT}/`,
    // An in-memory database and no judge keys: a run never calls the outside judge and leaves no files.
    env: { PORT: String(PORT), DB_PATH: ':memory:', JUDGE_API_KEY: '', JUDGE_BASE_URL: '', JUDGE_MODEL: '' },
    reuseExistingServer: false,
    timeout: 20_000,
  },
  projects: [
    { name: 'desktop', use: desktop },
    { name: 'phone', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: 'reduced-motion', use: { ...desktop, reducedMotion: 'reduce' } },
  ],
});

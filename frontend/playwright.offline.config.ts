import { defineConfig, devices } from '@playwright/test';

/**
 * Essais hors ligne contre l'application construite, service worker actif.
 * Séparés de la suite principale, qui bloque les service workers.
 * PW_CHROMIUM : chemin d'un Chromium déjà installé (facultatif).
 */
const port = 4199;
export default defineConfig({
  testDir: './tests/e2e-offline',
  timeout: 30_000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: `npx vite build --outDir .offline-dist --emptyOutDir && node tests/e2e-offline/server.mjs ${port}`,
    url: `http://127.0.0.1:${port}/`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { VITE_TRAINING_AUDIO_PACKS: '1', VITE_API_BASE_URL: `http://127.0.0.1:${port}` },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

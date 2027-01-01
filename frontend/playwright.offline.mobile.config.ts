import { defineConfig, devices } from '@playwright/test';
import baseline from './playwright.offline.config';

/** Opt-in only: no browser download or paid runner is started by this config. */
export default defineConfig({
  ...baseline,
  workers: 1,
  projects: [
    { name: 'android-emulated', use: { ...devices['Pixel 7'], ...baseline.use } },
    { name: 'iphone-webkit-emulated', use: { ...devices['iPhone 13'], ...baseline.use,
      // PW_CHROMIUM may point to a local Chrome; never give WebKit that binary.
      launchOptions: {} } },
  ],
});

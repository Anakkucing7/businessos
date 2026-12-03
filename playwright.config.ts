import { defineConfig } from '@playwright/test';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const testDatabase = join(tmpdir(), `businessos-playwright-${process.pid}-${randomUUID()}.sqlite`);
const viteCli = resolve(process.cwd(), 'node_modules/vite/bin/vite.js');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    browserName: 'chromium',
    channel: process.env.CI ? undefined : 'chrome',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `"${process.execPath}" "${viteCli}" --host 127.0.0.1 --port 5174 --strictPort --bypass-lock`,
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    timeout: 30_000,
    env: { BUSINESSOS_DEMO_DATABASE_PATH: testDatabase },
  },
});

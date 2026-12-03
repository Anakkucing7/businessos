import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const screenshotDirectory = join(tmpdir(), 'businessos-playwright-evidence');

test('dashboard to cashier to persisted cash sale', async ({ page }) => {
  const runtimeErrors: string[] = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));

  await page.goto('/');
  await expect(page).toHaveTitle('BusinessOS');
  await expect(page.locator('.businessos-demo-label')).toHaveText('Database lokal · data simulasi untuk pengembangan');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.locator('[data-vite-error-overlay]')).toHaveCount(0);

  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: join(screenshotDirectory, 'dashboard-desktop.png'), fullPage: false });

  await page.getByRole('button', { name: 'Buka kasir' }).click();
  await expect(page.getByRole('heading', { name: 'Kasir' })).toBeVisible();
  const addCoffee = page.getByRole('button', { name: 'Tambah Kopi susu gula aren' }).first();
  await addCoffee.click();
  await addCoffee.click();
  await expect(page.getByTestId('cart-line-coffee-aren')).toBeVisible();
  await expect(page.getByRole('strong').filter({ hasText: 'Rp 56.000' })).toBeVisible();

  await page.getByRole('spinbutton', { name: 'Uang diterima' }).fill('100000');
  await expect(page.getByTestId('cash-change')).toContainText('44.000');
  await page.getByRole('button', { name: /Selesaikan transaksi/ }).click();
  const receipt = page.getByRole('dialog', { name: 'Struk transaksi berhasil' });
  await expect(receipt).toBeVisible();
  await expect(receipt.getByText('Transaksi berhasil')).toBeVisible();
  await expect(receipt.getByText('Rp 44.000')).toBeVisible();

  await page.getByRole('button', { name: 'Transaksi baru' }).click();
  await expect(page.getByText('Stok 40')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Kasir' })).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(hasHorizontalOverflow).toBe(false);
  await page.screenshot({ path: join(screenshotDirectory, 'cashier-mobile.png'), fullPage: true });

  await page.getByRole('button', { name: 'Dashboard' }).first().click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const dashboard = await page.request.get('/api/v1/dashboard');
  expect(dashboard.ok()).toBe(true);
  const dashboardData = await dashboard.json();
  expect(dashboardData.data.orders[0].address).toBe('Transaksi kasir lokal');
  expect(runtimeErrors).toEqual([]);
});

test('Corbel Products navigation opens the SQLite catalog in read-only demo mode', async ({ page }) => {
  const runtimeErrors: string[] = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  await page.goto('/');
  await page.locator('[data-tab="products"]').click();
  await expect(page.getByRole('heading', { name: 'Produk', exact: true })).toBeVisible();
  await expect(page.getByText('Katalog & inventori · Demo SQLite, hanya baca')).toBeVisible();
  await expect(page.getByRole('row', { name: /Kopi susu gula aren/ })).toBeVisible();
  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: join(screenshotDirectory, 'catalog-desktop.png'), fullPage: false });
  await page.getByRole('tab', { name: 'Stok gudang' }).click();
  await expect(page.getByRole('heading', { name: 'Ledger tidak tersedia di demo' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(hasHorizontalOverflow).toBe(false);
  await page.screenshot({ path: join(screenshotDirectory, 'catalog-stock-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Dashboard' }).first().click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test('KPI tiles reflow without chart overlap at 851px tablet width', async ({ page }) => {
  const runtimeErrors: string[] = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.setViewportSize({ width: 851, height: 689 });

  const keyFigures = page.getByRole('region', { name: 'Key figures' });
  await expect(keyFigures).toBeVisible();
  const columnCount = await keyFigures.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
  expect(columnCount).toBe(2);
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(horizontalOverflow).toBe(false);

  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: join(screenshotDirectory, 'dashboard-tablet-851.png'), fullPage: false });
  expect(runtimeErrors).toEqual([]);
});

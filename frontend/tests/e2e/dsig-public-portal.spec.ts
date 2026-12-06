import { test, expect } from '@playwright/test';

test.describe('Portail public DSIG v6', () => {
  for (const width of [360, 390, 768, 1440]) {
    test(`navigation et mise en page à ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#/');
      const portal = page.locator('.cr-dsig-public');
      await expect(portal.getByRole('heading', { name: 'Votre avenir commence sur la route.' })).toBeVisible();
      await expect(portal.getByText('Plateforme en préparation institutionnelle.')).toBeVisible();
      await expect(portal.getByText('135 centres agréés')).toHaveCount(0);
      await expect(portal.getByText('200 questions officielles')).toHaveCount(0);
      await expect(portal.getByRole('link', { name: 'Connexion', exact: true })).toHaveAttribute('href', '#/login');
      await expect(portal.getByRole('link', { name: 'Créer un compte', exact: true })).toHaveAttribute('href', '#/register');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await expect.poll(() => portal.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    });
  }
});

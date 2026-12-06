import { test, expect } from '@playwright/test';

test.describe('Connexion DSIG — présentation', () => {
  for (const width of [390, 1440]) {
    test(`formulaire et clavier à ${width}px`, async ({ page }) => {
      await page.setViewportSize({width,height:900});
      await page.goto('/#/login');
      const login = page.locator('.cr-dsig-login');
      await expect(login.getByRole('heading', {name:'Connexion',exact:true})).toBeVisible();
      await expect(login.getByText('CodeRoute Guinée · DSIG Consulting')).toBeVisible();
      const email = login.getByRole('textbox',{name:'Adresse email'});
      const password = login.getByLabel('Mot de passe');
      await expect(password).toHaveCount(1);
      await expect(password).toHaveAttribute('autocomplete','current-password');
      const toggle = login.getByRole('button',{name:'Afficher la saisie'});
      await email.fill('test@example.invalid');
      await password.fill('fixture-not-a-real-password');
      await password.focus();
      await page.keyboard.press('Tab');
      await expect(toggle).toBeFocused();
      await page.keyboard.press('Space');
      await expect(password).toHaveAttribute('type','text');
      await expect(login.getByRole('button',{name:'Masquer la saisie'})).toHaveAttribute('aria-pressed','true');
      await page.keyboard.press('Space');
      await expect(password).toHaveAttribute('type','password');
      await expect(login.getByRole('link',{name:'Retour à l’accueil'})).toHaveAttribute('href','#/');
      await expect(login.getByRole('link',{name:'Créer un compte candidat'})).toHaveAttribute('href','#/register');
    });
  }
});

import { expect, test, type Page } from '@playwright/test';

/** Une panne garde la session sans rien afficher de protégé ; un refus du serveur déconnecte. */
const USER = { id: 'u', email: 'essai@example.test', full_name: 'Essai', role: 'candidate', is_active: true };
const jwt = (exp: number) => `e30.${Buffer.from(JSON.stringify({ exp })).toString('base64')}.sig`;
const VALID = jwt(4_102_444_800);
const EXPIRED = jwt(1_000_000_000);

async function signIn(page: Page, { access = VALID, refresh = 'renouvellement' } = {}) {
  await page.addInitScript(([access, refresh]) => {
    // Seulement au premier chargement : un rechargement doit voir l'état réel.
    if (sessionStorage.getItem('pret')) return;
    sessionStorage.setItem('pret', '1');
    localStorage.setItem('coderoute-auth-token', access);
    if (refresh) localStorage.setItem('coderoute-refresh-token', refresh);
  }, [access, refresh]);
  await page.route('**/api/v1/**', route => route.fulfill({ json: [] }));
}
const answer = (page: Page, path: string, status: number, body: unknown = { detail: 'Essai' }) =>
  page.route(`**/api/v1/auth/${path}`, route => route.fulfill({ status, json: body }));
const cut = (page: Page, path: string) => page.route(`**/api/v1/auth/${path}`, route => route.abort('internetdisconnected'));
const tokens = (page: Page) => page.evaluate(() => [
  localStorage.getItem('coderoute-auth-token'), localStorage.getItem('coderoute-refresh-token'),
]);
const unreachable = (page: Page) => page.getByRole('heading', { name: 'Pas de réseau' });
const connected = (page: Page) => page.locator('header.topbar');

test('coupure au chargement : session gardée, rien de protégé, puis reprise', async ({ page }) => {
  await signIn(page);
  await cut(page, 'me');
  await page.goto('/#/training');
  await expect(unreachable(page)).toBeVisible();
  await expect(connected(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Démarrer l'entraînement/ })).toHaveCount(0);
  expect(await tokens(page)).toEqual([VALID, 'renouvellement']);

  await answer(page, 'me', 200, USER);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(connected(page)).toBeVisible();
  await expect(unreachable(page)).toHaveCount(0);
});

test('le retour du réseau relance la vérification', async ({ page }) => {
  await signIn(page);
  await cut(page, 'me');
  await page.goto('/#/training');
  await expect(unreachable(page)).toBeVisible();
  await answer(page, 'me', 200, USER);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(connected(page)).toBeVisible();
});

test('retour du réseau annoncé trop tôt : nouvel essai sans intervention', async ({ page }) => {
  await signIn(page);
  await cut(page, 'me');
  await page.goto('/#/training');
  await expect(unreachable(page)).toBeVisible();
  const failed = page.waitForEvent('requestfailed', request => request.url().endsWith('/auth/me'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await failed;
  await expect(unreachable(page)).toBeVisible();
  await answer(page, 'me', 200, USER);
  await expect(connected(page)).toBeVisible({ timeout: 15_000 });
});

test('serveur en panne (503) : session gardée', async ({ page }) => {
  await signIn(page);
  await answer(page, 'me', 503);
  await page.goto('/#/training');
  await expect(unreachable(page)).toBeVisible();
  expect(await tokens(page)).toEqual([VALID, 'renouvellement']);
});

for (const [name, fail] of [
  ['coupé', (page: Page) => cut(page, 'refresh')],
  ['en panne', (page: Page) => answer(page, 'refresh', 502)],
  ['limité', (page: Page) => answer(page, 'refresh', 429)],
] as const) {
  test(`jeton expiré et renouvellement ${name} : session gardée, rien de protégé`, async ({ page }) => {
    await signIn(page, { access: EXPIRED });
    await answer(page, 'me', 401);
    await fail(page);
    await page.goto('/#/training');
    await expect(unreachable(page)).toBeVisible();
    await expect(connected(page)).toHaveCount(0);
    expect(await tokens(page)).toEqual([EXPIRED, 'renouvellement']);
  });
}

test('session révoquée : déconnexion, même après rechargement', async ({ page }) => {
  await signIn(page);
  await answer(page, 'me', 401);
  await answer(page, 'refresh', 401);
  await page.goto('/#/training');
  await expect(page).toHaveURL(/#\/login$/);
  await expect(unreachable(page)).toHaveCount(0);
  expect(await tokens(page)).toEqual([null, null]);
  await page.reload();
  await expect(connected(page)).toHaveCount(0);
  await expect(unreachable(page)).toHaveCount(0);
});

test('jeton expiré sans renouvellement possible : déconnexion, même hors ligne', async ({ page }) => {
  await signIn(page, { access: EXPIRED, refresh: '' });
  await cut(page, 'me');
  await page.goto('/#/training');
  await expect.poll(() => tokens(page)).toEqual([null, null]);
  await expect(connected(page)).toHaveCount(0);
  await expect(unreachable(page)).toHaveCount(0);
});

test('compte refusé (403) : déconnexion', async ({ page }) => {
  await signIn(page);
  await answer(page, 'me', 403);
  await page.goto('/#/training');
  await expect.poll(() => tokens(page)).toEqual([null, null]);
  await expect(connected(page)).toHaveCount(0);
});

test('rôle non autorisé : accès refusé après une panne comme avant', async ({ page }) => {
  await signIn(page);
  await cut(page, 'me');
  await page.goto('/#/admin');
  await expect(unreachable(page)).toBeVisible();
  await answer(page, 'me', 200, USER);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('heading', { name: 'Accès non autorisé' })).toBeVisible();
});

test('se déconnecter pendant la panne efface la session', async ({ page }) => {
  await signIn(page);
  await cut(page, 'me');
  await page.goto('/#/training');
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/#\/login$/);
  await expect(unreachable(page)).toHaveCount(0);
  expect(await tokens(page)).toEqual([null, null]);
});

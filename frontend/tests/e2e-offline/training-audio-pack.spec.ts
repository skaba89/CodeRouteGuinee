import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const PACKS = join(process.cwd(), '.offline-dist', 'training-audio');
const TEXT = 'Question fictive avec audio ?';
const OPTIONS = ['Réponse fictive un', 'Réponse fictive deux'];
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const key = (text: string, options: string[]) => sha(JSON.stringify([text, ...options]));

/** Tonalité WAV : vérifie le lecteur, pas une langue. */
function tone(frequency: number, seconds = 0.6): Buffer {
  const rate = 16_000, count = Math.round(rate * seconds), data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + count * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) data.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * frequency * i / rate)), 44 + i * 2);
  return data;
}

function publish(version = 1, change: (pack: any) => void = () => {}, locale = 'sus-Latn') {
  const folder = join(PACKS, locale);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const clips = ['question', 'A', 'B'].map((role, i) => {
    const data = tone(300 + 100 * i + version);
    const hash = sha(data);
    writeFileSync(join(folder, `${hash}.wav`), data);
    return { role, path: `${hash}.wav`, sha256: hash, bytes: data.length, mime: 'audio/wav' };
  });
  const pack = { schema_version: 1, scope: 'training_only', pack_id: 'essai-fictif', version, locale, synthetic: true,
    total_bytes: clips.reduce((sum, clip) => sum + clip.bytes, 0), items: [{ text_sha256: key(TEXT, OPTIONS), clips }] };
  change(pack);
  writeFileSync(join(folder, 'pack.json'), JSON.stringify(pack));
  return { folder, clips };
}

async function open(page: Page, { role = 'candidate', locale = 'sus' }: { role?: string | null; locale?: string } = {}) {
  await page.addInitScript(([userRole, language, languageKey]) => {
    // Compte les voix du navigateur : aucune lecture française ne doit partir.
    (window as any).spoken = 0;
    window.speechSynthesis.speak = () => { (window as any).spoken++; };
    if (sessionStorage.getItem('pret')) return;
    sessionStorage.setItem('pret', '1');
    localStorage.setItem(languageKey!, language!);
    const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
    if (userRole) localStorage.setItem('coderoute-auth-token',
      `${part({ alg: 'none' })}.${part({ role: userRole, exp: Math.floor(Date.now() / 1000) + 3600 })}.essai`);
  }, [role, locale, 'cr-locale'] as const);
  await page.goto('/#/training');
}

const panel = (page: Page) => page.getByTestId('training-audio-panel');
const group = (page: Page) => page.getByTestId('training-question-audio');
const install = (page: Page) => panel(page).getByRole('button', { name: /Télécharger l’audio|Mettre à jour/ }).click();
const ready = (page: Page) => expect(panel(page)).toContainText('Audio prêt, même sans réseau.');
const start = (page: Page) => page.getByRole('button', { name: /Démarrer l'entraînement/ }).click();
const cacheNames = (page: Page) => page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('cr-training-audio:')));

test.beforeEach(() => rmSync(PACKS, { recursive: true, force: true }));

test('l’empreinte du texte est celle de l’outil Python', () => {
  expect(key('Priorité à droite ?', ['Oui', 'Non'])).toBe('e8eacd03d1059d3133a49bbddbe8b2af090c2c885d114f219271672b441b8eb8');
});

test('télécharge, coupe le réseau, puis lit la question et toutes les options', async ({ page, context }) => {
  publish();
  await open(page);
  await install(page);
  await ready(page);
  await expect(panel(page)).toContainText('Voix de synthèse');
  // Une première séance en ligne met les questions en cache ; la suivante se fait sans réseau.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await start(page);
  await expect(page.getByText(TEXT)).toBeVisible();
  await page.evaluate(() => { window.location.hash = '#/'; });
  await expect(page.getByText(TEXT)).toHaveCount(0);
  await page.evaluate(() => { window.location.hash = '#/training'; });
  await context.setOffline(true);
  await start(page);
  // Les deux questions sont tirées dans l'ordre du serveur fictif.
  await expect(page.getByText(TEXT)).toBeVisible();
  const seen = page.evaluate(() => new Promise<string[]>(resolve => {
    const values: string[] = [];
    new MutationObserver(() => {
      const value = document.querySelector<HTMLElement>('[data-testid=training-question-audio]')?.dataset.playing ?? '';
      if (value !== values.at(-1)) values.push(value);
      if (values.length > 1 && value === '') resolve(values);
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-playing'] });
  }));
  await group(page).getByRole('button', { name: 'Tout écouter' }).click();
  expect(await seen).toEqual(['0', '1', '2', '']);
  expect(await page.evaluate(() => (window as any).spoken)).toBe(0);
});

test('questions déjà chargées et audio restent utilisables hors ligne, sans lecture automatique', async ({ page, context }) => {
  publish();
  await open(page);
  await install(page);
  await ready(page);
  await start(page);
  await context.setOffline(true);
  await expect(group(page)).toHaveAttribute('data-playing', '');
  await group(page).getByRole('button', { name: 'Écouter la réponse A' }).click();
  await expect(group(page)).toHaveAttribute('data-playing', '1');
  await group(page).getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(900);
  await expect(group(page)).toHaveAttribute('data-playing', '1');
  await group(page).getByRole('button', { name: 'Reprendre' }).click();
  await expect(group(page)).toHaveAttribute('data-playing', '');
  // Question absente du pack : on le dit, sans français ni autre audio.
  await page.getByRole('button', { name: /Réponse fictive un/ }).click();
  await page.getByRole('button', { name: /Question suivante/ }).click();
  await expect(page.getByText('Pas d’audio en Soussou pour cette question.')).toBeVisible();
  await expect(group(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).spoken)).toBe(0);
});

test('une coupure en plein téléchargement n’installe rien, puis la reprise se termine', async ({ page, context }) => {
  const { clips } = publish();
  await open(page);
  await install(page);
  await expect(panel(page)).toContainText('Téléchargement : 1 sur 3');
  await context.setOffline(true);
  await expect(panel(page)).toContainText('Téléchargement interrompu');
  await expect(panel(page)).toContainText('Téléchargez l’audio');
  await context.setOffline(false);
  const requested: string[] = [];
  page.on('request', request => requested.push(request.url()));
  await install(page);
  await ready(page);
  expect(requested.some(url => url.endsWith(clips[0].path))).toBe(false);
});

test('un fichier altéré sur le serveur est refusé', async ({ page }) => {
  const { folder, clips } = publish();
  writeFileSync(join(folder, clips[2].path), tone(999));
  await open(page);
  await install(page);
  await expect(panel(page)).toContainText('Un fichier audio est abîmé');
  await expect(panel(page)).toContainText('Téléchargez l’audio');
});

test('un fichier altéré dans l’appareil n’est jamais lu', async ({ page }) => {
  const { clips } = publish();
  await open(page);
  await install(page);
  await ready(page);
  await page.evaluate(async path => {
    const name = (await caches.keys()).find(k => k.startsWith('cr-training-audio:'))!;
    await (await caches.open(name)).put(`/${path}`, new Response('altéré'));
  }, clips[1].path);
  await start(page);
  await expect(page.getByText('Un fichier audio est abîmé')).toBeVisible();
  await expect(group(page)).toHaveCount(0);
});

for (const [name, change] of Object.entries<(pack: any) => void>({
  'clé de correction': pack => { pack.items[0].correct_answer = 'B'; },
  'portée examen': pack => { pack.scope = 'official_exam'; },
  'autre variante': pack => { pack.locale = 'fuf-Latn'; },
  'chemin externe': pack => { pack.items[0].clips[0].path = 'https://example.test/a.wav'; },
  'option manquante': pack => { pack.items[0].clips.splice(1, 1); },
})) {
  test(`pack refusé : ${name}`, async ({ page }) => {
    publish(1, change);
    await open(page);
    await install(page);
    await expect(panel(page)).toContainText('Ce pack audio est invalide');
    expect(await cacheNames(page)).toEqual([]);
  });
}

test('mise à jour complète ou rien, et pas de retour à une version ancienne', async ({ page }) => {
  publish(2);
  await open(page);
  await install(page);
  await ready(page);
  const { folder, clips } = publish(3);
  rmSync(join(folder, clips[2].path));
  await install(page);
  await expect(panel(page)).toContainText('Un fichier audio est abîmé');
  await expect(panel(page)).toContainText('version 2');
  publish(3);
  await install(page);
  await ready(page);
  await expect(panel(page)).toContainText('version 3');
  expect(await cacheNames(page)).toHaveLength(1);
  publish(1);
  await install(page);
  await expect(panel(page)).toContainText('plus ancien que le vôtre');
  await expect(panel(page)).toContainText('version 3');
});

test('langue sans pack : message honnête, sans emprunter le soussou', async ({ page }) => {
  publish();
  await open(page, { locale: 'kss' });
  await install(page);
  await expect(panel(page)).toContainText('Aucun audio approuvé dans cette langue');
  await start(page);
  await expect(page.getByText('Pas d’audio en Kissi pour cette question.')).toBeVisible();
  expect(await page.evaluate(() => (window as any).spoken)).toBe(0);
});

test('la déconnexion efface l’audio ; le cache ne contient ni jeton ni correction', async ({ page }) => {
  publish();
  await open(page);
  await install(page);
  await ready(page);
  const content = await page.evaluate(async () => {
    const name = (await caches.keys()).find(k => k.startsWith('cr-training-audio:'))!;
    return (await (await caches.open(name)).match('/pack.json'))!.text();
  });
  expect(content).not.toMatch(/correct|explanation|Réponse|Question|token|essai@/);
  await page.locator('button.topbar-logout[title="Déconnexion"]').click();
  await expect.poll(() => cacheNames(page)).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('cr-training-audio:')))).toEqual([]);
});

test('sans connexion ou avec un rôle non autorisé, le panneau n’existe pas', async ({ page, browser }) => {
  await open(page, { role: null });
  await page.waitForLoadState('networkidle');
  await expect(panel(page)).toHaveCount(0);
  const other = await browser.newPage();
  await open(other, { role: 'center' });
  await other.waitForLoadState('networkidle');
  await expect(panel(other)).toHaveCount(0);
  await other.close();
});

test('en français, l’entraînement garde son comportement actuel', async ({ page }) => {
  await open(page, { locale: 'fr' });
  await expect(page.getByRole('button', { name: /Démarrer l'entraînement/ })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test('recharger hors ligne garde la session sans montrer l’entraînement, puis reprend au retour du réseau', async ({ page, context }) => {
  publish();
  await open(page);
  await install(page);
  await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pas de réseau' })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.setOffline(false);
  await expect(panel(page)).toContainText('1 question(s) audio, version 1.', { timeout: 15_000 });
});

for (const width of [360, 390, 768, 1440]) {
  test(`lisible et utilisable au clavier à ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    publish();
    await open(page);
    const box = (await panel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await panel(page).getByRole('button', { name: 'Télécharger l’audio' }).focus();
    await page.keyboard.press('Enter');
    await ready(page);
    await start(page);
    const controls = (await group(page).boundingBox())!;
    expect(controls.x + controls.width).toBeLessThanOrEqual(width);
    await group(page).getByRole('button', { name: 'Écouter la réponse B' }).focus();
    await page.keyboard.press('Enter');
    await expect(group(page)).toHaveAttribute('data-playing', '2');
  });
}

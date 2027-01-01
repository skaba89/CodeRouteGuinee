import { expect, test, type Page } from '@playwright/test';

/** Examen en langue nationale : l'enregistrement exact ou rien, jamais du français à la place. */
const ATTEMPT = 'attempt-national-audio';
const QUESTIONS = [1, 2].map(number => ({
  id: `q-${number}`, number, category: 'Essai', text: `Question fictive ${number} ?`,
  options: [`Choix ${number}A`, `Choix ${number}B`], media_url: null, media_type: null, media_alt: null,
}));

interface Options { locale: string; recorded?: number[]; blocked?: boolean; slow?: boolean }

async function openExam(page: Page, { locale, recorded = [], blocked = false, slow = false }: Options) {
  const langs: (string | null)[] = [];
  await page.addInitScript(({ locale, blocked, slow }) => {
    const payload = btoa(JSON.stringify({ exp: 4_102_444_800 }));
    localStorage.setItem('coderoute-auth-token', `e30.${payload}.sig`);
    localStorage.setItem('cr-locale', locale);
    const log = { spoken: [] as string[], played: [] as string[], paused: [] as string[] };
    (window as any).audioLog = log;
    // Sons réellement en cours. En développement, React monte chaque écran deux fois : le premier
    // son est lancé puis coupé, seul ce décompte dit ce que le candidat entend.
    const active = new Set<object>();
    (window as any).activeSounds = () => active.size;
    window.speechSynthesis.speak = utterance => { log.spoken.push(utterance.text); };
    (window as any).Audio = class {
      constructor(readonly src: string) {}
      async play() {
        if (slow) await new Promise(resolve => setTimeout(resolve, 600));
        if (blocked && !(window as any).allowed) throw new DOMException('', 'NotAllowedError');
        if (!this.src.startsWith('https://audio.example.test/')) throw new DOMException('', 'NotSupportedError');
        log.played.push(this.src);
        active.add(this);
      }
      pause() { log.paused.push(this.src); active.delete(this); }
    };
  }, { locale, blocked, slow });
  const json = (pattern: string, body: unknown) => page.route(pattern, route => route.fulfill({ json: body }));
  await json('**/api/v1/auth/me', { id: 'u', email: 'essai@example.test', full_name: 'Essai', role: 'candidate', is_active: true });
  await json('**/api/v1/auth/csrf-token', { csrf_token: 'essai' });
  await json('**/api/v1/exams/start-from-booking', { id: ATTEMPT, candidate_id: 'c', session_id: 's', status: 'started', score: null, passed: null });
  await json(`**/api/v1/exams/${ATTEMPT}/status`, { attempt_id: ATTEMPT, status: 'started', remaining_seconds: 1700, elapsed_seconds: 100, total_seconds: 1800, question_count: 2, score: null, passed: null, expired: false });
  await json(`**/api/v1/exams/${ATTEMPT}/answers`, { attempt_id: ATTEMPT, answers: {}, saved: 0, status: 'started' });
  await page.route(`**/api/v1/exams/${ATTEMPT}/questions*`, route => {
    const lang = new URL(route.request().url()).searchParams.get('lang');
    langs.push(lang);
    return route.fulfill({ json: { attempt_id: ATTEMPT, duration_seconds: 1800, threshold: 35, questions: QUESTIONS.map(q => ({
      // Comme le serveur : pas d'enregistrement si la langue n'est pas demandée.
      ...q, audio_url: lang && recorded.includes(q.number) ? `https://audio.example.test/${lang}/${q.id}.mp3` : null,
    })) } });
  });
  await page.goto('/#/exam');
  await page.getByPlaceholder('GN-CONV-2026-000001').fill('GN-CONV-ESSAI');
  await page.getByRole('button', { name: "Démarrer l'examen officiel" }).click();
  await expect(page.getByText('Question fictive 1 ?')).toBeVisible();
  return langs;
}

const log = (page: Page) => page.evaluate(() => (window as any).audioLog as { spoken: string[]; played: string[]; paused: string[] });
const activeSounds = (page: Page) => page.evaluate(() => (window as any).activeSounds() as number);
const national = (page: Page) => page.getByTestId('national-question-audio');
async function nextQuestion(page: Page) {
  await page.getByRole('button', { name: /Choix 1A/ }).click();
  await page.getByRole('button', { name: /Suivante/ }).click();
  await expect(page.getByText('Question fictive 2 ?')).toBeVisible();
}

test('sans enregistrement : on le dit, et le français ne part que sur demande', async ({ page }) => {
  expect(await openExam(page, { locale: 'sus' })).toEqual(['sus']);
  await expect(national(page)).toHaveText('Pas d’audio en Soussou pour cette question.');
  await page.waitForTimeout(500);
  expect((await log(page)).spoken).toEqual([]);
  await page.getByRole('button', { name: 'Écouter en français' }).click();
  await expect.poll(async () => (await log(page)).spoken).toEqual(['Question fictive 1 ?. A. Choix 1A. B. Choix 1B']);
});

test('enregistrement : joué dans la langue demandée, arrêté à la question suivante', async ({ page }) => {
  await openExam(page, { locale: 'sus', recorded: [1] });
  const first = 'https://audio.example.test/sus/q-1.mp3';
  await expect(page.getByRole('button', { name: 'Écouter en Soussou' })).toBeVisible();
  expect(new Set((await log(page)).played)).toEqual(new Set([first]));
  expect(await activeSounds(page)).toBe(1);
  await nextQuestion(page);
  await expect(national(page)).toHaveText('Pas d’audio en Soussou pour cette question.');
  const after = await log(page);
  expect(await activeSounds(page)).toBe(0);
  expect(new Set(after.played)).toEqual(new Set([first]));
  expect(after.spoken).toEqual([]);
});

test('un enregistrement encore en chargement ne parle pas sur la question suivante', async ({ page }) => {
  await openExam(page, { locale: 'sus', recorded: [1], slow: true });
  await nextQuestion(page);
  await expect(national(page)).toHaveText('Pas d’audio en Soussou pour cette question.');
  const after = await log(page);
  // Le son finit de charger après le changement de question, mais il est coupé aussitôt.
  await page.waitForTimeout(800);
  expect(await activeSounds(page)).toBe(0);
  expect(after.spoken).toEqual([]);
});

test('lecture automatique refusée par le navigateur : un appui suffit', async ({ page }) => {
  await openExam(page, { locale: 'sus', recorded: [1], blocked: true });
  const listen = page.getByRole('button', { name: 'Écouter en Soussou' });
  await expect(listen).toBeVisible();
  expect((await log(page)).played).toEqual([]);
  await page.evaluate(() => { (window as any).allowed = true; });
  await listen.click();
  await expect.poll(() => activeSounds(page)).toBe(1);
  expect((await log(page)).spoken).toEqual([]);
});

test('le français demandé s’arrête à la question suivante', async ({ page }) => {
  await openExam(page, { locale: 'ff' });
  await page.getByRole('button', { name: 'Écouter en français' }).click();
  await nextQuestion(page);
  await expect(page.getByRole('button', { name: 'Écouter en français' })).toBeVisible();
  await page.waitForTimeout(400);
  expect((await log(page)).spoken.filter(text => text.includes('fictive 2'))).toEqual([]);
});

test('en français, rien ne change', async ({ page }) => {
  expect(await openExam(page, { locale: 'fr' })).toEqual([null]);
  await expect(national(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Écouter la question' })).toBeVisible();
  expect(await log(page)).toEqual({ spoken: [], played: [], paused: [] });
});

test('entraînement : pas de lecture française automatique', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('coderoute-auth-token', `e30.${btoa(JSON.stringify({ exp: 4_102_444_800 }))}.sig`);
    localStorage.setItem('cr-locale', 'sus');
    (window as any).spoken = 0;
    window.speechSynthesis.speak = () => { (window as any).spoken++; };
  });
  await page.route('**/api/v1/auth/me', route => route.fulfill({ json: { id: 'u', email: 'essai@example.test', full_name: 'Essai', role: 'candidate', is_active: true } }));
  await page.route('**/api/v1/training/questions*', route => route.fulfill({ json: [{ index: 0, category: 'vitesse', category_label: 'Essai', text: 'Question fictive ?', options: ['Un', 'Deux'], correct_answer: 'Un', explanation: '' }] }));
  await page.goto('/#/training');
  await page.getByRole('button', { name: /Démarrer l'entraînement/ }).click();
  await expect(page.getByText('Pas d’audio en Soussou pour cette question.')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).spoken)).toBe(0);
  await page.getByRole('button', { name: 'Écouter en français' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).spoken)).toBe(1);
});

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('bandeau DSIG et contrat de présentation school', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/pages/driving-school.tsx'), 'utf8');
  expect(source).toContain('className="page-header cr-dsig-school-header"');
  expect(source).toContain('<h1>Tableau de bord pédagogique</h1>');
  expect(source).toContain('{!isSchool && <section aria-label="Exemples pédagogiques fictifs">');
  expect(source).toContain('setListStatus("error")');
  expect(source).toContain('Impossible de charger les candidats.');
  expect(source).toContain('{isSchool && <SchoolCandidatesPanel />}');
});

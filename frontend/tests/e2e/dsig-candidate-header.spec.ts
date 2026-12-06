import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('le bandeau candidat reste isolé des actions métier', () => {
  const page = readFileSync(resolve(process.cwd(), 'src/pages/candidate.tsx'), 'utf8');
  const css = readFileSync(resolve(process.cwd(), 'src/pages/candidate-dsig.css'), 'utf8');
  expect(page).toContain('className="page-header cr-dsig-candidate-header"');
  expect(page).toContain('<h1>Mon dossier</h1>');
  expect(page).toContain('downloadConvocationPdf(bk.reference)');
  expect(css).toContain('.cr-dsig-candidate-header h1');
  expect(css).toContain('@media(max-width:480px)');
});

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('bandeau DSIG et contrat de présentation center', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/pages/center.tsx'), 'utf8');
  expect(source).toContain('className="page-header cr-dsig-center-header"');
  expect(source).toContain('<h1>Gestion des examens</h1>');
  expect(source).toContain('onSubmit={handleEntry}');
});

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('le bandeau national conserve les actions de reporting', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/pages/ministerial.tsx'), 'utf8');
  expect(source).toContain('className="page-header cr-dsig-national-header"');
  expect(source).toContain('Tableau de bord national — DNTT');
  expect(source).toContain('downloadInstitutionalReportCsv()');
  expect(source).toContain('downloadInstitutionalReportPdf()');
  expect(source).toContain('{!canAdmin &&');
});

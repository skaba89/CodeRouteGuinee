# G0 — Baseline et programme 99/100 (DSIG Consulting)
Date : 2026-12-06. Référence audit : fb15b032dfe535fee417543d5349636d0ae229e6.
## Preuves et limites
Cinq workflows push terminés avec succès au SHA de référence : CI, Fullstack Business E2E, National Code Readiness, P11 SOC CI, Frontend Build and Edge Bridge CI. Aucun test relancé dans cet audit. README annonce ~1300 tests et 84 % de couverture ; seuil CI 80 %. Exclusions Playwright et dette Ruff présentes. VPS non interrogé. Score provisoire 75/100, non certifié.
## Lots et portes
- G0 : inventaire lecture seule, SHA déployé, état services, migrations, backup/restauration isolée, preuves CI.
- C01 EX-01 : reprendre PR #267 et sa revue ; import revalidation #268 intégré. Snapshot immuable, transaction atomique, projection sans correction, tests concurrence PostgreSQL, timeout et Edge. Migration 0018 à vérifier. Accord explicite sur le plan avant code.
- C02 : règles versionnées (0019 sous réserve de contrôle Alembic), paramètres provisoires inchangés.
- C03 : finalisation idempotente et reprise serveur, sans changer règles.
- C04 : rôles DB runtime/migration, MFA/RBAC et non-régression.
- C05 : banque hors dépôt et homologation DNTT ; aucune règle inventée.
- C06–C10 : paiements sandbox puis qualification autorisée, Edge terrain, monitoring, restauration, charge réelle.
- C11–C12 : design DSIG et accessibilité ; branche indépendante, sans changer API ni gardes.
- C13–C15 : dette tests, documentation, pilote institutionnel.
- G99 : preuves reproductibles, aucun P0 ouvert, décisions DNTT et pilote validés.
## Règles d'exécution
Branches depuis main vérifié, PR brouillon, aucun auto-merge. Lots migrations séquentiels ; design isolé des composants métier sensibles. Tests complets, PostgreSQL jetable, E2E authentifiés, sécurité et revue domaine. Pas de secrets, données réelles ou banque officielle dans Git. Aucun déploiement ni migration hors base jetable sans accord explicite. Retour arrière documentaire par revert ; pas de rollback destructeur des preuves d'examen.
## Score
Grille provisoire à remplacer par mesures vérifiables : architecture 10, fonctionnel 15, sécurité 15, intégrité 20, QA 10, exploitation 10, UX/accessibilité 10, conformité 10. Chaque axe justifié par preuves et statut non vérifié explicite. Aucune augmentation attribuée à la seule documentation. NO-GO examen officiel tant que EX-01 et homologation non résolus.

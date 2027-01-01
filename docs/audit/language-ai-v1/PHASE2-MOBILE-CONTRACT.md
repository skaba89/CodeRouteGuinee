# P08 — Qualification hors ligne / mobile (brouillon)

Aucune modification de l'application, de l'authentification ou de l'examen.
Le test Node exécute le vrai consommateur TypeScript avec doubles de stockage
et réseau, sans dépendance npm, avec octets fictifs (pas de voix).

Depuis frontend, Node 22.13+ avec transformation TS :
```sh
node --experimental-transform-types --test tests/offline-contract/language-pack.test.mjs
```
Résultat local sur Node 24.24.0 : 8/8, pour les six variantes exactes,
l'absence de repli français, le refus de manifeste d'une autre langue,
les clips hors ligne et la purge. Aucun modèle ni audio linguistique validé.

## Matrice navigateur (opt-in)

Une fois les dépendances ET navigateurs Chromium/WebKit déjà disponibles, dans
un environnement de développement jetable, sans téléchargement additionnel :
```sh
./node_modules/.bin/playwright test -c playwright.offline.mobile.config.ts
```
Sous PowerShell : `& .\node_modules\.bin\playwright.cmd test -c playwright.offline.mobile.config.ts`.

Le profil Pixel 7 utilise Chromium ; le profil iPhone 13 utilise WebKit.
Ce sont des émulations, pas des appareils réels. Statut ici : NOT_RUN
(dépendances projet et WebKit non disponibles localement). Aucun runner facturé
ni installation déclenché par ce lot.

Sur appareils physiques Android/Chrome et iPhone/Safari, documenter :
- téléchargement et reprise après coupure ; mesure taille/stockage ;
- lecture explicite de tous les clips de la question, sans repli vers une autre langue ;
- verrouillage écran, reprise, éviction du cache et déconnexion ;
- rechargement hors ligne : le comportement actuel doit conserver le contrôle
  d'identité et bloquer les pages protégées jusqu'au retour du réseau ;
- lecture après échange d'un pack synthétique versionné avec le générateur P07
  lorsque celui-ci est disponible, et rejeu des tests sécurité.

Ne pas changer la politique d'authentification pour masquer une limitation.
Ne jamais publier un pack d'examen ou une voix non autorisée. Validation mobile
physique, intégration du générateur, benchmark linguistique : NO-GO tant que
preuves non réunies. Ce lot n'active aucun flag et ne déploie rien.

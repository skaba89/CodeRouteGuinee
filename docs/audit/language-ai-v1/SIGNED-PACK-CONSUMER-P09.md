# P09 — vérification des signatures côté navigateur

Entraînement uniquement; ne modifie ni examen ni authentification.
L'option VITE_TRAINING_AUDIO_PACKS reste désactivée par défaut. Aucun
secret, aucune clé de production, aucune installation ou publication.

## Contrat P07
- pack.sig : 64 octets binaires, signature Ed25519 des octets exacts de pack.json.
- VITE_TRAINING_AUDIO_SIGNING_KEYS : clé publique brute Ed25519 encodée
  en 64 caractères hexadécimaux minuscules, éventuellement une seconde
  clé de transition séparée par une virgule. Ancre épinglée à la construction;
  ne pas récupérer la clé depuis le pack. Aucun paramètre privé.
- VITE_TRAINING_AUDIO_MIN_SIGNED_VERSION : entier positif (défaut 1).
- En mode signé tout pack, y compris synthétique, doit être signé.
  En l'absence de clé, les packs réels sont refusés; les fixtures
  synthétiques historiques restent possibles seulement pour les essais
  du mode non signé. Ne pas activer ce mode pour un pilote commercial.
- Vérification avant stockage des clips et lors de chaque accès au
  manifeste en cache, y compris hors ligne. Pas de repli si WebCrypto/
  Ed25519 non pris en charge. Chaque clip reste vérifié par empreinte et taille.
- Taille totale exacte, noms/MIME conformes au générateur et version sûre.
- Plancher version/empreinte par langue conservé après déconnexion
  (aucune donnée personnelle); une même version ne peut être substituée.
  Ce mécanisme local est une protection de meilleur effort, pas un
  compteur matériel : effacement des données du site, navigateur compromis
  ou courses multionglets nécessitent une politique de version serveur.
- Retirer une clé révoquée et relever le plancher dans une nouvelle
  construction; une révocation immédiate hors ligne n'est pas garantie.

## Validation
Depuis frontend, Node 22.13+ :
```sh
node --experimental-transform-types --test tests/offline-contract/signed-pack.test.mjs
```
12/12 nouveaux tests sur le consommateur TypeScript, WebCrypto Node réel,
clé étrangère, altérations, absence de signature, rotation, rollback,
doubles de stockage/réseau, interopérabilité OpenSSL (clés éphémères).
8/8 tests P08 historiques rejoués localement sur la même modification;
aucune duplication des fichiers de P08 dans cette PR. Pas de voix réelle.
Typecheck Vite complet, navigateurs/appareils réels et stratégie de version
serveur restent NOT_RUN/à qualifier. Aucun passage en production autorisé.

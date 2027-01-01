# P07 — lots audio signés, hors ligne (candidat)

Le générateur local existant reste la source de la qualification du lot (droits,
revues, audio entièrement décodé et contrôlé). Ce wrapper construit le pack
d'entraînement schema 1, ajoute la signature Ed25519 détachée `pack.sig` des
octets exacts de `pack.json`, vérifie la signature et l'ensemble des fichiers,
puis écrit le dossier final (sans écraser un pack existant).

```
python scripts/training_audio_signed_pack.py build manifeste.json plan.json medias/ sortie/pack /cle-privee.pem /cle-publique.pem --min-version 2 --training-only
python scripts/training_audio_signed_pack.py verify sortie/pack /cle-publique.pem --locale sus-Latn --min-version 2 --training-only
```

Préconditions: OpenSSL (Ed25519), FFmpeg et FFprobe déjà installés. Aucune
installation ni génération de clé automatique; fournir les clés de test
ou une paire administrée hors du pack. La clé privée Ed25519 doit être
locale, non chiffrée pour ce processus non interactif, et strictement privée
(mode POSIX 0600; sur Windows, ACL à vérifier manuellement). Ne jamais
versionner ni copier cette clé avec les médias. La clé publique de confiance
doit être distribuée séparément, authentifiée; un fichier fourni par le
distributeur du pack n'est pas une ancre de confiance.

Le format JSON et les empreintes sont inchangés; le frontend existant ne
vérifie **pas** la signature. La vérification locale du distributeur est
disponible maintenant; le contrôle de signature côté navigateur, la
gestion des clés (rotation/révocation) et la persistance fiable du dernier
numéro de version restent nécessaires avant une redistribution fiable.
Le plancher de version est explicitement fourni au vérificateur, pas déduit
d'un manifeste non fiable. Le consommateur continue d'interdire les corrigés.

Les essais utilisent des tonalités synthétiques FFmpeg et des clés
éphémères, jamais des modèles vocaux ni du matériel officiel. La signature
authentifie un pack, pas les revues humaines ni les compétences linguistiques.
Générer un vrai lot à partir d'une voix nécessite d'abord la preuve de licence,
l'exécution et la validation linguistique; le générateur de synthèse P04 devra
produire le lot d'entrée qualifié selon ce contrat. Aucun pack publié.
